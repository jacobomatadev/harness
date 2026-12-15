import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

HARNESS = Path(__file__).resolve().parents[1]
VIEWER_LAUNCH = Path("tools") / "architecture-viewer" / "launch.json"
VIEWER_FIXTURE = {
    "name": "architecture-viewer",
    "runtimeExecutable": "sh",
    "runtimeArgs": ["-c", "exec \"$(ls -d ~/.claude/plugins/cache/harness/harness/*/tools/architecture-viewer | tail -1)/serve\" 4410"],
    "port": 4410,
}
GIT = ["git", "-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "init.defaultBranch=main"]


def run(*command, cwd, env=None):
    return subprocess.run(command, cwd=cwd, env=env, capture_output=True, text=True, check=False)


def git(*arguments, cwd):
    result = run(*GIT, *arguments, cwd=cwd)
    if result.returncode != 0:
        raise AssertionError(result.stderr)
    return result.stdout.strip()


class SetupHarness(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.work = Path(tempfile.mkdtemp())
        cls.commit = git("rev-parse", "HEAD", cwd=HARNESS)
        cls.plugin = cls.installed_plugin()
        cls.repository = cls.project()
        cls.viewer = json.loads((cls.plugin / VIEWER_LAUNCH).read_text())
        cls.setup = cls.write("--python", "service", "--typescript", "web", "--expo", "mobile")

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.work)

    @classmethod
    def installed_plugin(cls):
        plugin = cls.work / "cache" / "harness" / "harness" / "0.1.0"
        shutil.copytree(HARNESS / "skills", plugin / "skills")
        shutil.copytree(HARNESS / ".claude-plugin", plugin / ".claude-plugin")
        launch = plugin / VIEWER_LAUNCH
        launch.parent.mkdir(parents=True)
        if (HARNESS / VIEWER_LAUNCH).exists():
            shutil.copy(HARNESS / VIEWER_LAUNCH, launch)
        else:
            launch.write_text(json.dumps(VIEWER_FIXTURE, indent=2))
        configuration = cls.work / "claude"
        (configuration / "plugins").mkdir(parents=True)
        (configuration / "plugins" / "installed_plugins.json").write_text(
            json.dumps(
                {
                    "version": 2,
                    "plugins": {
                        "harness@harness": [
                            {"scope": "user", "installPath": str(plugin), "version": "0.1.0", "gitCommitSha": cls.commit}
                        ]
                    },
                }
            )
        )
        cls.configuration = configuration
        return plugin

    @classmethod
    def project(cls):
        origin = cls.work / "origin.git"
        git("init", "--bare", str(origin), cwd=cls.work)
        seed = cls.work / "seed"
        git("init", str(seed), cwd=cls.work)
        (seed / "CLAUDE.md").write_text("# Project\n\n## Agent skills\n\nSee `docs/agents/`.\n")
        (seed / "legacy").mkdir()
        (seed / "legacy" / "package.json").write_text('{ "name": "legacy" }\n')
        (seed / ".claude").mkdir()
        (seed / ".claude" / "launch.json").write_text(
            json.dumps(
                {
                    "version": "0.0.1",
                    "configurations": [
                        {"name": "docs", "runtimeExecutable": "python3", "runtimeArgs": ["-m", "http.server"], "port": 8000},
                        {"name": "architecture-viewer", "runtimeExecutable": "old/serve", "port": 4410},
                    ],
                },
                indent=2,
            )
        )
        git("add", ".", cwd=seed)
        git("commit", "-m", "Start", cwd=seed)
        git("push", str(origin), "main", cwd=seed)
        repository = cls.work / "project"
        git("clone", str(origin), str(repository), cwd=cls.work)
        git("remote", "set-head", "origin", "--delete", cwd=repository)
        return repository

    @classmethod
    def write(cls, *programs):
        environment = {**os.environ, "CLAUDE_CONFIG_DIR": str(cls.configuration)}
        return run(str(cls.plugin / "skills" / "setup-harness" / "write"), ".", *programs, cwd=cls.repository, env=environment)

    def check(self, program):
        return run("./check", cwd=self.repository / program)

    def assert_red(self, program, seeded, message):
        written = []
        try:
            for name, text in seeded.items():
                path = self.repository / program / name
                path.parent.mkdir(parents=True, exist_ok=True)
                original = path.read_text() if path.exists() else None
                written.append((path, original))
                path.write_text(text)
            result = self.check(program)
        finally:
            for path, original in reversed(written):
                if original is None:
                    path.unlink()
                else:
                    path.write_text(original)
            for path, _ in written:
                for folder in [path.parent, *path.parent.parents]:
                    if folder == self.repository / program:
                        break
                    if folder.exists() and not any(folder.iterdir()):
                        folder.rmdir()
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn(message, result.stdout + result.stderr)

    def test_the_setup_succeeds(self):
        self.assertEqual(self.setup.returncode, 0, self.setup.stdout + self.setup.stderr)

    def test_the_python_program_passes_its_check(self):
        result = self.check("service")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_the_typescript_program_passes_its_check(self):
        result = self.check("web")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_the_expo_program_passes_its_check(self):
        result = self.check("mobile")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_only_the_expo_program_takes_the_expo_base(self):
        self.assertIn("eslint-config-expo", (self.repository / "mobile" / "package.json").read_text())
        self.assertNotIn("expo", (self.repository / "web" / "package.json").read_text())

    def test_a_python_comment_is_red(self):
        main = (self.repository / "service" / "src" / "main.py").read_text()
        self.assert_red("service", {"src/main.py": "# Starts the service.\n" + main}, "No comments or docstrings.")

    def test_a_python_environment_read_outside_the_composition_root_is_red(self):
        self.assert_red(
            "service",
            {"src/orders/__init__.py": 'import os\n\nREGION = os.environ["REGION"]\n'},
            "Only the composition root (src/main.py) reads the environment",
        )

    def test_a_python_import_of_another_modules_interior_is_red(self):
        self.assert_red(
            "service",
            {
                "src/billing/__init__.py": "",
                "src/billing/_invoice.py": "TOTAL = 1\n",
                "src/orders/__init__.py": "from src.billing._invoice import TOTAL\n\nDOUBLE = TOTAL * 2\n",
            },
            "src.orders -> src.billing._invoice",
        )

    def test_a_typescript_comment_is_red(self):
        main = (self.repository / "web" / "src" / "main.ts").read_text()
        self.assert_red("web", {"src/main.ts": "// Starts the app.\n" + main}, "No comments.")

    def test_a_typescript_environment_read_outside_the_composition_root_is_red(self):
        self.assert_red(
            "web",
            {
                "src/orders/index.ts": "export { region } from './region'\n",
                "src/orders/region.ts": "export const region = process.env['REGION']\n",
            },
            "Only the composition root (src/main.ts) reads the environment",
        )

    def test_a_typescript_import_of_another_modules_interior_is_red(self):
        self.assert_red(
            "web",
            {
                "src/billing/index.ts": "export { total } from './invoice'\n",
                "src/billing/invoice.ts": "export const total = 1\n",
                "src/orders/index.ts": "export { double } from './double'\n",
                "src/orders/double.ts": "import { total } from '../billing/invoice'\n\nexport const double = total * 2\n",
            },
            "only-the-interface-of-another-module",
        )

    def test_the_copied_files_name_the_harness_commit(self):
        stamp = f"source: jacobomatadev/harness@{self.commit}"
        for name in [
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
        ]:
            with self.subTest(name):
                self.assertIn(stamp, (self.repository / name).read_text())

    def test_the_code_instructions_keep_what_the_project_had(self):
        instructions = (self.repository / "CLAUDE.md").read_text()
        self.assertTrue(instructions.startswith("# Project\n\n## Agent skills\n"))
        self.assertIn("[service/check](service/check)", instructions)
        self.assertIn("[web/check](web/check)", instructions)
        self.assertIn("[mobile/check](mobile/check)", instructions)

    def test_an_existing_program_is_never_touched(self):
        before = (self.repository / "legacy" / "package.json").read_text()
        result = self.write("--typescript", "legacy")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("legacy", result.stderr)
        self.assertEqual((self.repository / "legacy" / "package.json").read_text(), before)
        self.assertEqual(sorted(path.name for path in (self.repository / "legacy").iterdir()), ["package.json"])

    def test_the_viewer_joins_the_launch_configurations(self):
        launch = json.loads((self.repository / ".claude" / "launch.json").read_text())
        self.assertEqual(
            launch["configurations"],
            [
                {"name": "docs", "runtimeExecutable": "python3", "runtimeArgs": ["-m", "http.server"], "port": 8000},
                self.viewer,
            ],
        )

    def test_origin_head_points_at_the_default_branch(self):
        self.assertEqual(git("symbolic-ref", "refs/remotes/origin/HEAD", cwd=self.repository), "refs/remotes/origin/main")


if __name__ == "__main__":
    unittest.main()
