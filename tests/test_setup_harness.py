import json
import os
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING

import pytest

if TYPE_CHECKING:
    from collections.abc import Iterator

HARNESS = Path(__file__).resolve().parents[1]
VIEWER_LAUNCH = Path("tools") / "atlas" / "launch.json"
GIT = [
    "git",
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "-c",
    "init.defaultBranch=main",
]
MATT_SETUP = {"docs/agents/issue-tracker.md": "# Issue tracker\n"}
DOCS = {
    "name": "docs",
    "runtimeExecutable": "python3",
    "runtimeArgs": ["-m", "http.server"],
    "port": 8000,
}

type Written = list[tuple[Path, str | None]]
type Ran = subprocess.CompletedProcess[str]


def run(*command: str, cwd: Path, env: dict[str, str] | None = None) -> Ran:
    return subprocess.run(
        command, cwd=cwd, env=env, capture_output=True, text=True, check=False
    )


def git(*arguments: str, cwd: Path) -> str:
    result = run(*GIT, *arguments, cwd=cwd)
    if result.returncode != 0:
        raise AssertionError(result.stderr)
    return result.stdout.strip()


COMMIT = git("rev-parse", "HEAD", cwd=HARNESS)


@dataclass(frozen=True)
class Plugin:
    folder: Path
    configuration: Path

    def write(self, repository: Path, *programs: str) -> Ran:
        environment = {**os.environ, "CLAUDE_CONFIG_DIR": str(self.configuration)}
        write = self.folder / "skills" / "setup-harness" / "write"
        return run(str(write), ".", *programs, cwd=repository, env=environment)


@pytest.fixture(scope="module")
def work(tmp_path_factory: pytest.TempPathFactory) -> Iterator[Path]:
    folder = tmp_path_factory.mktemp("harness")
    yield folder
    shutil.rmtree(folder)


@pytest.fixture(scope="module")
def plugin(work: Path) -> Plugin:
    version = COMMIT[:12]
    folder = work / "cache" / "harness" / "harness" / version
    shutil.copytree(HARNESS / "skills", folder / "skills")
    shutil.copytree(HARNESS / ".claude-plugin", folder / ".claude-plugin")
    (folder / VIEWER_LAUNCH).parent.mkdir(parents=True)
    shutil.copy(HARNESS / VIEWER_LAUNCH, folder / VIEWER_LAUNCH)
    configuration = work / "claude"
    (configuration / "plugins").mkdir(parents=True)
    install = {
        "scope": "user",
        "installPath": str(folder),
        "version": version,
        "gitCommitSha": COMMIT,
    }
    installed = {"version": 2, "plugins": {"harness@harness": [install]}}
    (configuration / "plugins" / "installed_plugins.json").write_text(
        json.dumps(installed)
    )
    return Plugin(folder, configuration)


def project(work: Path, name: str, files: dict[str, str]) -> Path:
    origin = work / f"{name}.git"
    git("init", "--bare", str(origin), cwd=work)
    seed = work / f"{name}-seed"
    git("init", str(seed), cwd=work)
    for path, text in files.items():
        (seed / path).parent.mkdir(parents=True, exist_ok=True)
        (seed / path).write_text(text)
    git("add", ".", cwd=seed)
    git("commit", "-m", "Start", cwd=seed)
    git("push", str(origin), "main", cwd=seed)
    repository = work / name
    git("clone", str(origin), str(repository), cwd=work)
    git("remote", "set-head", "origin", "--delete", cwd=repository)
    return repository


@pytest.fixture(scope="module")
def repository(work: Path) -> Path:
    stale = [
        {"name": name, "runtimeExecutable": "old/serve", "port": 4410}
        for name in ["atlas", "architecture-viewer"]
    ]
    launch = {"version": "0.0.1", "configurations": [DOCS, *stale]}
    return project(
        work,
        "project",
        {
            **MATT_SETUP,
            "CLAUDE.md": "# Project\n\n## Agent skills\n\nSee `docs/agents/`.\n",
            "legacy/package.json": '{ "name": "legacy" }\n',
            ".claude/launch.json": json.dumps(launch, indent=2),
        },
    )


@pytest.fixture(scope="module")
def setup(plugin: Plugin, repository: Path) -> Ran:
    return plugin.write(
        repository, "--python", "service", "--typescript", "web", "--expo", "mobile"
    )


@pytest.fixture(scope="module")
def inside(plugin: Plugin, work: Path) -> tuple[Path, Ran]:
    files = {
        **MATT_SETUP,
        "AGENTS.md": "# Project\n",
        "package.json": '{ "name": "app" }\n',
    }
    repository = project(work, "inside", files)
    return repository, plugin.write(repository, "--python", "tools/one")


def check(repository: Path, program: str) -> Ran:
    return run("./check", cwd=repository / program)


def seed(repository: Path, program: str, files: dict[str, str]) -> Written:
    written: Written = []
    for name, text in files.items():
        path = repository / program / name
        path.parent.mkdir(parents=True, exist_ok=True)
        written.append((path, path.read_text() if path.exists() else None))
        path.write_text(text)
    return written


def unseed(repository: Path, program: str, written: Written) -> None:
    for path, original in reversed(written):
        if original is None:
            path.unlink()
        else:
            path.write_text(original)
    for path, _ in written:
        for folder in [path.parent, *path.parent.parents]:
            if folder == repository / program:
                break
            if folder.exists() and not any(folder.iterdir()):
                folder.rmdir()


def assert_red(
    repository: Path, program: str, files: dict[str, str], message: str
) -> None:
    written = seed(repository, program, files)
    try:
        result = check(repository, program)
    finally:
        unseed(repository, program, written)
    assert result.returncode != 0, result.stdout + result.stderr
    assert message in result.stdout + result.stderr


@pytest.mark.usefixtures("setup")
class TestANewRepository:
    def test_the_setup_succeeds(self, setup: Ran) -> None:
        assert setup.returncode == 0, setup.stdout + setup.stderr

    @pytest.mark.parametrize("program", ["service", "web", "mobile"])
    def test_each_program_passes_its_check(
        self, repository: Path, program: str
    ) -> None:
        result = check(repository, program)
        assert result.returncode == 0, result.stdout + result.stderr

    def test_only_the_expo_program_takes_the_expo_base(self, repository: Path) -> None:
        assert (
            "eslint-config-expo" in (repository / "mobile" / "package.json").read_text()
        )
        assert "expo" not in (repository / "web" / "package.json").read_text()

    def test_a_python_comment_is_red(self, repository: Path) -> None:
        main = (repository / "service" / "src" / "main.py").read_text()
        commented = {"src/main.py": "# Starts the service.\n" + main}
        assert_red(repository, "service", commented, "No comments or docstrings.")

    def test_a_python_environment_read_outside_the_composition_root_is_red(
        self, repository: Path
    ) -> None:
        assert_red(
            repository,
            "service",
            {"src/orders/__init__.py": 'import os\n\nREGION = os.environ["REGION"]\n'},
            "Only the composition root (src/main.py) reads the environment",
        )

    def test_a_python_import_of_another_modules_interior_is_red(
        self, repository: Path
    ) -> None:
        assert_red(
            repository,
            "service",
            {
                "src/billing/__init__.py": "",
                "src/billing/_invoice.py": "TOTAL = 1\n",
                "src/orders/__init__.py": (
                    "from src.billing._invoice import TOTAL\n\nDOUBLE = TOTAL * 2\n"
                ),
            },
            "src.orders -> src.billing._invoice",
        )

    def test_a_typescript_comment_is_red(self, repository: Path) -> None:
        main = (repository / "web" / "src" / "main.ts").read_text()
        assert_red(
            repository,
            "web",
            {"src/main.ts": "// Starts the app.\n" + main},
            "No comments.",
        )

    def test_a_typescript_environment_read_outside_the_composition_root_is_red(
        self, repository: Path
    ) -> None:
        assert_red(
            repository,
            "web",
            {
                "src/orders/index.ts": "export { region } from './region'\n",
                "src/orders/region.ts": "export const region = process.env['REGION']\n",
            },
            "Only the composition root (src/main.ts) reads the environment",
        )

    def test_a_typescript_import_of_another_modules_interior_is_red(
        self, repository: Path
    ) -> None:
        assert_red(
            repository,
            "web",
            {
                "src/billing/index.ts": "export { total } from './invoice'\n",
                "src/billing/invoice.ts": "export const total = 1\n",
                "src/orders/index.ts": "export { double } from './double'\n",
                "src/orders/double.ts": (
                    "import { total } from '../billing/invoice'\n\n"
                    "export const double = total * 2\n"
                ),
            },
            "only-the-interface-of-another-module",
        )

    @pytest.mark.parametrize(
        "name",
        [
            "CODING_STANDARDS.md",
            "CODING_CASES.md",
            "CLAUDE.md",
            "service/pyproject.toml",
            "service/no-comments.yml",
            "service/check",
            "web/eslint.config.mjs",
            "web/.dependency-cruiser.cjs",
            "web/tsconfig.json",
            "web/package.json",
            "web/check",
        ],
    )
    def test_the_copied_files_name_the_harness_commit(
        self, repository: Path, name: str
    ) -> None:
        assert (
            f"source: jacobomatadev/harness@{COMMIT}" in (repository / name).read_text()
        )

    def test_the_code_instructions_keep_what_the_project_had_and_name_every_check(
        self, repository: Path
    ) -> None:
        instructions = (repository / "CLAUDE.md").read_text()
        assert instructions.startswith("# Project\n\n## Agent skills\n")
        checks = (
            "[service/check](service/check), [web/check](web/check) "
            "and [mobile/check](mobile/check)"
        )
        assert f"A change is done when {checks} pass." in instructions

    def test_agents_md_links_to_the_existing_claude_md(self, repository: Path) -> None:
        assert (repository / "AGENTS.md").readlink() == Path("CLAUDE.md")

    def test_an_existing_program_is_never_touched(
        self, plugin: Plugin, repository: Path
    ) -> None:
        before = (repository / "legacy" / "package.json").read_text()
        result = plugin.write(repository, "--typescript", "legacy")
        assert result.returncode != 0
        assert "legacy" in result.stderr
        assert (repository / "legacy" / "package.json").read_text() == before
        assert sorted(path.name for path in (repository / "legacy").iterdir()) == [
            "package.json"
        ]

    def test_the_viewer_joins_the_launch_configurations(
        self, plugin: Plugin, repository: Path
    ) -> None:
        launch = json.loads((repository / ".claude" / "launch.json").read_text())
        viewer = json.loads((plugin.folder / VIEWER_LAUNCH).read_text())
        assert launch["configurations"] == [DOCS, viewer]

    def test_origin_head_points_at_the_default_branch(self, repository: Path) -> None:
        assert (
            git("symbolic-ref", "refs/remotes/origin/HEAD", cwd=repository)
            == "refs/remotes/origin/main"
        )


class TestAProgramInsideAnExistingOne:
    def test_the_setup_warns_that_the_existing_program_may_pick_it_up(
        self, inside: tuple[Path, Ran]
    ) -> None:
        repository, result = inside
        assert result.returncode == 0, result.stdout + result.stderr
        assert (
            f"{repository / 'tools/one'} is inside the existing program {repository}"
            in result.stdout
        )

    def test_claude_md_links_to_the_existing_agents_md(
        self, inside: tuple[Path, Ran]
    ) -> None:
        repository, _ = inside
        assert (repository / "CLAUDE.md").readlink() == Path("AGENTS.md")

    def test_one_check_passes(self, inside: tuple[Path, Ran]) -> None:
        repository, _ = inside
        done = "A change is done when [tools/one/check](tools/one/check) passes."
        assert done in (repository / "AGENTS.md").read_text()


def test_a_codex_install_names_the_commit_of_its_git_copy(work: Path) -> None:
    folder = work / "codex" / "plugins" / "cache" / "harness" / "harness" / "local"
    shutil.copytree(HARNESS / "skills", folder / "skills")
    (folder / VIEWER_LAUNCH).parent.mkdir(parents=True)
    shutil.copy(HARNESS / VIEWER_LAUNCH, folder / VIEWER_LAUNCH)
    git("init", str(folder), cwd=work)
    git("add", ".", cwd=folder)
    git("commit", "-m", "Release", cwd=folder)
    repository = project(work, "codex-project", MATT_SETUP)
    result = Plugin(folder, work / "codex").write(repository)
    assert result.returncode == 0, result.stdout + result.stderr
    source = f"source: jacobomatadev/harness@{git('rev-parse', 'HEAD', cwd=folder)}"
    assert source in (repository / "CODING_STANDARDS.md").read_text()


def test_a_repository_without_matts_setup_is_refused(
    plugin: Plugin, work: Path
) -> None:
    repository = project(work, "unprepared", {"README.md": "# Project\n"})
    result = plugin.write(repository, "--python", "service")
    assert result.returncode != 0
    assert "/setup-matt-pocock-skills" in result.stderr
    assert sorted(path.name for path in repository.iterdir()) == [".git", "README.md"]
