import subprocess
from typing import TYPE_CHECKING

from tests.checkout import TOOL, code_of

if TYPE_CHECKING:
    from pathlib import Path


def test_the_snapshot_prints_the_map_of_several_programs(tmp_path: Path) -> None:
    code_of(tmp_path)
    (tmp_path / ".gitignore").write_text("node_modules\n")
    git = ["git", "-C", str(tmp_path), "-c", "user.name=T", "-c", "user.email=t@t"]
    subprocess.run([*git, "init", "--quiet"], check=True)
    subprocess.run([*git, "add", "."], check=True)
    subprocess.run([*git, "commit", "--quiet", "-m", "Start"], check=True)

    run = subprocess.run(
        [str(TOOL / "snapshot"), "--lens", "map", "--base", "HEAD"],
        cwd=tmp_path,
        check=False,
        capture_output=True,
        text=True,
    )

    assert run.returncode == 0, run.stderr
    assert "<svg" in run.stdout
