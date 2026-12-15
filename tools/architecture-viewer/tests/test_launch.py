import json
import os
import subprocess
from typing import TYPE_CHECKING

from tests.checkout import TOOL

if TYPE_CHECKING:
    from pathlib import Path

LAUNCH = json.loads((TOOL / "launch.json").read_text())


def installed(config: Path, marketplace: str, plugin: str, version: str) -> Path:
    serve = config / "plugins/cache" / marketplace / plugin / version
    serve = serve / "tools/architecture-viewer/serve"
    serve.parent.mkdir(parents=True)
    serve.write_text('#!/bin/sh\necho "$0 $1"\n')
    serve.chmod(0o755)
    return serve


def test_it_serves_the_newest_viewer_the_plugin_installed(tmp_path: Path) -> None:
    installed(tmp_path, "harness", "harness", "0.9.0")
    newest = installed(tmp_path, "harness", "harness", "0.10.0")
    installed(tmp_path, "harness", "other", "1.0.0")

    served = subprocess.run(
        [LAUNCH["runtimeExecutable"], *LAUNCH["runtimeArgs"]],
        env={**os.environ, "CLAUDE_CONFIG_DIR": str(tmp_path)},
        check=True,
        capture_output=True,
        text=True,
    ).stdout

    assert served == f"{newest} {LAUNCH['port']}\n"
    assert LAUNCH["name"] == "architecture-viewer"


def test_without_the_plugin_it_says_how_to_install_it(tmp_path: Path) -> None:
    served = subprocess.run(
        [LAUNCH["runtimeExecutable"], *LAUNCH["runtimeArgs"]],
        env={**os.environ, "CLAUDE_CONFIG_DIR": str(tmp_path)},
        check=False,
        capture_output=True,
        text=True,
    )

    assert served.returncode != 0
    assert "/plugin install harness@harness" in served.stderr
