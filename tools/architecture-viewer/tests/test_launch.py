import json
import os
import subprocess
from typing import TYPE_CHECKING

from tests.checkout import TOOL

if TYPE_CHECKING:
    from pathlib import Path

LAUNCH = json.loads((TOOL / "launch.json").read_text())


def viewer(config: Path, version: str) -> Path:
    serve = config / "plugins/cache/harness/harness" / version
    serve = serve / "tools/architecture-viewer/serve"
    serve.parent.mkdir(parents=True)
    serve.write_text('#!/bin/sh\necho "$0 $1"\n')
    serve.chmod(0o755)
    return serve


def served(config: Path, project: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [LAUNCH["runtimeExecutable"], *LAUNCH["runtimeArgs"]],
        cwd=project,
        env={**os.environ, "CLAUDE_CONFIG_DIR": str(config)},
        check=False,
        capture_output=True,
        text=True,
    )


def test_it_serves_the_viewer_installed_for_the_project_or_else_for_the_user(
    tmp_path: Path,
) -> None:
    project = tmp_path / "project"
    project.mkdir()
    user = viewer(tmp_path, "0a1b2c3d4e5f")
    own = viewer(tmp_path, "9f8e7d6c5b4a")
    install = {
        "user": {"scope": "user", "installPath": str(user.parents[2])},
        "own": {
            "scope": "project",
            "projectPath": str(project.resolve()),
            "installPath": str(own.parents[2]),
        },
        "other": {
            "scope": "project",
            "projectPath": str(tmp_path),
            "installPath": str(own.parents[2]),
        },
    }
    installed = tmp_path / "plugins/installed_plugins.json"

    def serving(*installs: str) -> str:
        plugins = {"harness@harness": [install[each] for each in installs]}
        installed.write_text(json.dumps({"version": 2, "plugins": plugins}))
        return served(tmp_path, project).stdout

    assert serving("other", "user") == f"{user} {LAUNCH['port']}\n"
    assert serving("user", "own") == f"{own} {LAUNCH['port']}\n"
    assert LAUNCH["name"] == "architecture-viewer"


def test_without_the_plugin_it_says_how_to_install_it(tmp_path: Path) -> None:
    run = served(tmp_path, tmp_path)

    assert run.returncode != 0
    assert "/plugin install harness@harness" in run.stderr
