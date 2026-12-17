import os
import subprocess
import sys
from typing import TYPE_CHECKING

from structure.document import Structure
from tests.checkout import TOOL, code_of

if TYPE_CHECKING:
    from pathlib import Path

IDENTITY = ["-c", "user.name=Viewer", "-c", "user.email=viewer@example.com"]


def git(folder: Path, *command: str) -> str:
    return subprocess.run(
        ["git", "-C", str(folder), *IDENTITY, *command],
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()


def described(code: Path, base: str) -> Structure:
    run = subprocess.run(
        [sys.executable, "-m", "structure", str(code), "--base", base],
        cwd=TOOL,
        check=True,
        capture_output=True,
    )
    return Structure.model_validate_json(run.stdout)


def committed(folder: Path) -> Path:
    code = code_of(folder)
    (folder / ".gitignore").write_text("node_modules\n")
    git(folder, "init", "--quiet")
    git(folder, "add", ".")
    git(folder, "commit", "--quiet", "--message", "Base")
    return code


def test_a_draft_is_marked_against_the_commit_it_starts_from(tmp_path: Path) -> None:
    code = committed(tmp_path)
    shelf = code / "backend" / "src" / "areas" / "books" / "shelf.py"
    shelf.write_text(
        shelf.read_text().replace("pages: float", "pages: int")
        + "    edition: int = 0\n"
    )
    loans = code / "backend" / "src" / "areas" / "loans"
    loans.mkdir()
    (loans / "__init__.py").write_text("def renew() -> None: ...\n")

    structure = described(code, "HEAD")
    backend = next(each for each in structure.programs if each.id == "backend")
    book = next(symbol for symbol in backend.symbols if symbol.name == "Book")

    assert structure.base == f"HEAD · {git(tmp_path, 'rev-parse', '--short=7', 'HEAD')}"
    assert structure.since == git(tmp_path, "rev-parse", "HEAD")
    assert (book.change, [(field.name, field.change) for field in book.fields]) == (
        "changed",
        [("pages", "changed"), ("cover", None), ("edition", "added")],
    )
    assert [
        (module.id, module.change) for module in backend.modules if module.change
    ] == [("backend:src.areas.loans", "added")]
    assert backend.change is None


def test_a_program_the_base_lacks_is_marked_once(tmp_path: Path) -> None:
    code = committed(tmp_path)
    git(tmp_path, "rm", "--quiet", "-r", "programs/app")
    git(tmp_path, "commit", "--quiet", "--message", "Without the app")
    git(tmp_path, "checkout", "--quiet", "HEAD~1", "--", "programs/app")

    app = next(
        program for program in described(code, "HEAD").programs if program.id == "app"
    )

    assert app.change == "added"
    assert not [module for module in app.modules if module.change]


def test_a_value_and_a_type_of_one_name_are_unchanged_when_untouched(
    tmp_path: Path,
) -> None:
    (tmp_path / "programs" / "app" / "src" / "feature").mkdir(parents=True)
    (tmp_path / "programs" / "app" / "src" / "feature" / "mood.ts").write_text(
        "export const Mood = { CALM: 'calm', TENSE: 'tense' } as const\n"
        "export type Mood = (typeof Mood)[keyof typeof Mood]\n"
    )
    code = committed(tmp_path)

    app = next(
        program for program in described(code, "HEAD").programs if program.id == "app"
    )

    assert [
        (symbol.name, symbol.change) for symbol in app.symbols if symbol.change
    ] == []


def test_the_default_branch_is_named_by_the_branch_it_points_to(tmp_path: Path) -> None:
    code = committed(tmp_path)
    git(tmp_path, "update-ref", "refs/remotes/origin/main", "HEAD")
    git(
        tmp_path, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"
    )

    structure = described(code, "origin/HEAD")

    assert structure.base == (
        f"origin/main · {git(tmp_path, 'rev-parse', '--short=7', 'HEAD')}"
    )


def test_without_a_root_it_describes_the_repository_it_is_called_from(
    tmp_path: Path,
) -> None:
    code = committed(tmp_path)

    run = subprocess.run(
        [sys.executable, "-m", "structure"],
        cwd=code / "backend",
        env={**os.environ, "PYTHONPATH": str(TOOL)},
        check=True,
        capture_output=True,
    )

    assert [
        program.id for program in Structure.model_validate_json(run.stdout).programs
    ] == ["programs/app", "programs/backend"]
