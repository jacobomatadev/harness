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
    serve = serve / "tools/atlas/serve"
    serve.parent.mkdir(parents=True)
    serve.write_text('#!/bin/sh\necho "$0 $1"\n')
    serve.chmod(0o755)
    return serve


def served(
    config: Path, project: Path, port: dict[str, str] | None = None
) -> subprocess.CompletedProcess[str]:
    environment = {key: value for key, value in os.environ.items() if key != "PORT"} | (
        port or {}
    )
    return subprocess.run(
        [LAUNCH["runtimeExecutable"], *LAUNCH["runtimeArgs"]],
        cwd=project,
        env={**environment, "CLAUDE_CONFIG_DIR": str(config)},
        check=False,
        capture_output=True,
        text=True,
    )


def test_it_serves_the_viewer_updated_last_whatever_its_scope(tmp_path: Path) -> None:
    project = tmp_path / "project"
    project.mkdir()
    old = viewer(tmp_path, "0a1b2c3d4e5f")
    new = viewer(tmp_path, "9f8e7d6c5b4a")
    install = {
        "own, old": {
            "scope": "project",
            "projectPath": str(project.resolve()),
            "installPath": str(old.parents[2]),
            "lastUpdated": "2026-12-16T14:53:00.000Z",
        },
        "user, new": {
            "scope": "user",
            "installPath": str(new.parents[2]),
            "lastUpdated": "2026-12-16T16:49:00.000Z",
        },
        "other, new": {
            "scope": "project",
            "projectPath": str(tmp_path),
            "installPath": str(new.parents[2]),
            "lastUpdated": "2026-12-16T17:10:00.000Z",
        },
    }
    installed = tmp_path / "plugins/installed_plugins.json"

    def serving(*installs: str) -> str:
        plugins = {"harness@harness": [install[each] for each in installs]}
        installed.write_text(json.dumps({"version": 2, "plugins": plugins}))
        return served(tmp_path, project).stdout

    assert serving("own, old", "user, new") == f"{new} {LAUNCH['port']}\n"
    assert serving("other, new", "own, old") == f"{new} {LAUNCH['port']}\n"
    assert LAUNCH["name"] == "atlas"


def test_it_serves_on_the_port_the_preview_assigns(tmp_path: Path) -> None:
    serve = viewer(tmp_path, "0a1b2c3d4e5f")
    installed = tmp_path / "plugins/installed_plugins.json"
    installed.write_text(
        json.dumps(
            {
                "version": 2,
                "plugins": {
                    "harness@harness": [
                        {"scope": "user", "installPath": str(serve.parents[2])}
                    ]
                },
            }
        )
    )

    assert served(tmp_path, tmp_path, {"PORT": "4413"}).stdout == f"{serve} 4413\n"


def test_without_the_plugin_it_says_how_to_install_it(tmp_path: Path) -> None:
    run = served(tmp_path, tmp_path)

    assert run.returncode != 0
    assert "/plugin install harness@harness" in run.stderr
