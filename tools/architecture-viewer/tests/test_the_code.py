import subprocess
from pathlib import Path

from structure import describe
from structure.describe import PYTHON_RULES
from tests.checkout import TOOL

REPOSITORY = Path(
    subprocess.run(
        ["git", "-C", str(TOOL), "rev-parse", "--show-toplevel"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()
)
DESCRIBED = describe(REPOSITORY, TOOL.relative_to(REPOSITORY).as_posix())


def passes(folder: Path) -> bool:
    python = folder / "pyproject.toml"
    command = (
        ["uv", "run", "--quiet", "lint-imports", "--no-logo"]
        if python.is_file() and PYTHON_RULES in python.read_text()
        else ["npx", "depcruise", "src"]
    )
    return (
        subprocess.run(command, cwd=folder, check=False, capture_output=True).returncode
        == 0
    )


def test_the_rules_it_shows_broken_are_those_the_analyzers_report() -> None:
    assert DESCRIBED.programs
    for program in DESCRIBED.programs:
        assert all(rule.is_kept for rule in program.rules) == passes(
            REPOSITORY / program.path
        )


def test_nothing_the_code_imports_is_drawn_as_forbidden_while_the_rules_hold() -> None:
    for program in DESCRIBED.programs:
        if not all(rule.is_kept for rule in program.rules):
            continue
        parent = {module.id: module.parent for module in program.modules}
        forbidden = {(each.source, each.target) for each in program.forbidden}
        tops = {each.source for each in program.forbidden}
        drawn = [
            (dependency.source, dependency.target)
            for dependency in program.dependencies
            if (_top(dependency.source, tops, parent), dependency.target) in forbidden
        ]

        assert drawn == []


def _top(
    module: str | None, tops: set[str], parent: dict[str, str | None]
) -> str | None:
    while module is not None and module not in tops:
        module = parent.get(module)
    return module
