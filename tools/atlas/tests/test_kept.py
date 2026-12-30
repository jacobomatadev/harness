import os
import shutil
import signal
import subprocess
import sys
import time
from typing import TYPE_CHECKING

import pytest

from structure.document import Program, Structure
from structure.kept import NEWEST, Kept
from tests.checkout import TOOL
from tests.test_changes import committed, git

if TYPE_CHECKING:
    from collections.abc import Callable
    from pathlib import Path

EMPTY = Program(
    id="app",
    name="app",
    path="app",
    rules_file="app/pyproject.toml",
    modules=[],
    symbols=[],
    dependencies=[],
    relations=[],
    rules=[],
)


def described(code: Path, path: str) -> Structure:
    run = subprocess.run(
        [sys.executable, "-m", "structure", str(code), "--base", "HEAD"],
        cwd=TOOL,
        env={**os.environ, "PATH": path},
        check=True,
        capture_output=True,
    )
    return Structure.model_validate_json(run.stdout)


def only_git(folder: Path) -> str:
    folder.mkdir()
    (folder / "git").symlink_to(shutil.which("git") or "git")
    return str(folder)


def test_a_program_that_did_not_change_is_not_read_again(tmp_path: Path) -> None:
    code = committed(tmp_path)
    first = described(code, os.environ["PATH"])
    without_node = only_git(tmp_path / "bin")

    assert described(code, without_node) == first

    widget = code / "app" / "src" / "feature" / "widget.ts"
    widget.write_text(widget.read_text() + "export const depth = 1\n")
    with pytest.raises(subprocess.CalledProcessError):
        described(code, without_node)


def test_a_file_git_does_not_know_yet_is_read(tmp_path: Path) -> None:
    code = committed(tmp_path)
    described(code, os.environ["PATH"])
    (code / "app" / "src" / "feature" / "fresh.ts").write_text(
        "export const fresh = 1\n"
    )

    app = next(
        each
        for each in described(code, os.environ["PATH"]).programs
        if each.id == "app"
    )

    assert [module.id for module in app.modules if module.change] == [
        "app:src/feature/fresh"
    ]


def test_reading_leaves_the_repository_as_it_was(tmp_path: Path) -> None:
    code = committed(tmp_path)
    (code / "app" / "src" / "loose.ts").write_text("export const loose = 1\n")
    before = [git(tmp_path, "status", "--porcelain"), git(tmp_path, "count-objects")]

    described(code, os.environ["PATH"])

    assert before == [
        git(tmp_path, "status", "--porcelain"),
        git(tmp_path, "count-objects"),
    ]


def test_a_reading_stopped_halfway_leaves_nothing_behind(tmp_path: Path) -> None:
    code = committed(tmp_path)
    widget = code / "app" / "src" / "feature" / "widget.ts"
    widget.write_text(widget.read_text() + "export const halfway = 1\n")
    temporary = tmp_path / "temporary"
    temporary.mkdir()
    reading = subprocess.Popen(
        [sys.executable, "-m", "structure", str(code), "--base", "HEAD"],
        cwd=TOOL,
        env={**os.environ, "TMPDIR": str(temporary)},
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    while not list(temporary.iterdir()) and reading.poll() is None:
        time.sleep(0.01)
    time.sleep(0.3)

    os.killpg(reading.pid, signal.SIGTERM)

    assert reading.wait(timeout=20) != 0
    assert not [each for each in temporary.iterdir() if each.name.startswith("tmp")]


def counting(read: list[str]) -> Callable[[], Program]:
    def reading() -> Program:
        read.append("read")
        return EMPTY

    return reading


def test_what_was_kept_badly_is_read_again(tmp_path: Path) -> None:
    read: list[str] = []
    kept = Kept(tmp_path)
    kept.read("state", counting(read), lambda: True)
    kept.read("state", counting(read), lambda: True)
    (tmp_path / "state.json.zst").write_bytes(b"half")

    assert kept.read("state", counting(read), lambda: True) == EMPTY
    assert len(read) == 2


def test_what_changed_while_it_was_read_is_not_kept(tmp_path: Path) -> None:
    read: list[str] = []
    kept = Kept(tmp_path)

    kept.read("state", counting(read), lambda: False)
    kept.read("state", counting(read), lambda: True)

    assert len(read) == 2


def test_only_the_newest_are_kept(tmp_path: Path) -> None:
    kept = Kept(tmp_path)
    for state in range(NEWEST + 3):
        kept.read(str(state), lambda: EMPTY, lambda: True)

    assert len(list(tmp_path.iterdir())) == NEWEST
