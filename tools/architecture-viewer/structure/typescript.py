import subprocess
from pathlib import Path

from structure.document import Identity, Program

READER = Path(__file__).resolve().parent / "typescript.mts"


def read(folder: Path, identity: Identity) -> Program:
    run = subprocess.run(
        [
            "node",
            str(READER),
            str(folder),
            identity.id,
            identity.name,
            identity.path,
            identity.rules_file,
        ],
        check=True,
        stdout=subprocess.PIPE,
    )
    return Program.model_validate_json(run.stdout)
