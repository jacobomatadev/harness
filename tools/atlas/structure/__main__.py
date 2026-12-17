import argparse
import io
import json
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

from pydantic.json_schema import GenerateJsonSchema

from structure import Structure, compare, describe
from structure.describe import programs_in

TOOL = Path(__file__).resolve().parent.parent
ENVIRONMENTS = ("node_modules", ".venv")


class _Untitled(GenerateJsonSchema):
    def field_title_should_be_set(self, _: object) -> bool:
        return False


def _git(*command: str, folder: Path) -> bytes:
    return subprocess.run(
        ["git", "-C", str(folder), *command], check=True, stdout=subprocess.PIPE
    ).stdout


def _repository_of(folder: Path) -> Path:
    return Path(_git("rev-parse", "--show-toplevel", folder=folder).decode().strip())


def _itself_in(root: Path) -> str:
    return TOOL.relative_to(root).as_posix() if TOOL.is_relative_to(root) else ""


def _named(base: str, root: Path) -> str:
    if not base.endswith("/HEAD"):
        return base
    return _git("rev-parse", "--abbrev-ref", base, folder=root).decode().strip()


parser = argparse.ArgumentParser(
    prog="structure",
    description=(
        "Describe the modules, interfaces, data model and rules of the programs"
        " in a repository, those whose imports import-linter or dependency-cruiser"
        " check, as JSON."
    ),
)
parser.add_argument(
    "root",
    type=Path,
    nargs="?",
    help="the repository, the one of the working directory by default",
)
parser.add_argument(
    "--base", help="a git revision: marks what changed since the code left it"
)
parser.add_argument(
    "--head", help="a git revision: describes the code there instead of the folder's"
)
parser.add_argument(
    "--schema",
    action="store_true",
    help="print the JSON Schema of the document instead",
)
arguments = parser.parse_args()


def _at(revision: str, root: Path, into: Path) -> None:
    files = _git("ls-tree", "-r", "--name-only", revision, folder=root).decode()
    programs = programs_in(
        root,
        files.splitlines(),
        lambda file: _git("show", f"{revision}:./{file}", folder=root).decode(),
        _itself_in(root),
    )
    folders = [identity.path for identity, _ in programs]
    beside = _git(
        "ls-tree",
        "--format=%(objecttype) %(path)",
        revision,
        folder=root,
    ).decode()
    loose = [
        line.removeprefix("blob ")
        for line in beside.splitlines()
        if line.startswith("blob ")
    ]
    with tarfile.open(
        fileobj=io.BytesIO(_git("archive", revision, *folders, *loose, folder=root))
    ) as archive:
        archive.extractall(into, filter="data")
    for folder in folders:
        for environment in ENVIRONMENTS:
            installed = root / folder / environment
            if installed.is_dir() and (into / folder).is_dir():
                (into / folder / environment).symlink_to(installed.resolve())


def _described_at(revision: str, root: Path) -> Structure:
    with tempfile.TemporaryDirectory() as folder:
        _at(revision, root, Path(folder))
        described = subprocess.run(
            [sys.executable, "-m", "structure", folder],
            cwd=TOOL,
            check=True,
            stdout=subprocess.PIPE,
        )
    return Structure.model_validate_json(described.stdout)


if arguments.schema:
    json.dump(
        Structure.model_json_schema(mode="serialization", schema_generator=_Untitled),
        sys.stdout,
    )
else:
    root = (arguments.root or _repository_of(Path.cwd())).resolve()
    head = arguments.head or "HEAD"
    here = (
        describe(root, _itself_in(root))
        if arguments.head is None
        else _described_at(head, root)
    )
    if arguments.base is None:
        sys.stdout.write(here.model_dump_json())
    else:
        since = _git("merge-base", head, arguments.base, folder=root).decode().strip()
        sys.stdout.write(
            compare(
                here,
                _described_at(since, root),
                f"{_named(arguments.base, root)} · {since[:7]}",
                since,
            ).model_dump_json()
        )
