import io
import os
import shutil
import subprocess
import tarfile
import tempfile
from contextlib import contextmanager
from functools import cache
from hashlib import sha256
from pathlib import Path
from typing import TYPE_CHECKING

from structure.describe import Reader, programs_in

if TYPE_CHECKING:
    from collections.abc import Iterator, Mapping

    from structure.document import Identity

READER = Path(__file__).resolve().parent
LOCKS = ("uv.lock", "package-lock.json")
ENVIRONMENTS = ("node_modules", ".venv")
INSTALLED = ("", ".package-lock.json", "pyvenv.cfg")


def git(*command: str, folder: Path, places: Mapping[str, str] | None = None) -> bytes:
    return subprocess.run(
        ["git", "-C", str(folder), *command],
        check=True,
        stdout=subprocess.PIPE,
        env={**os.environ, **(places or {})},
    ).stdout


@cache
def _reader() -> str:
    written = [*sorted(READER.iterdir()), *(READER.parent / each for each in LOCKS)]
    return sha256(
        b"".join(file.read_bytes() for file in written if file.is_file())
    ).hexdigest()


class Tree:
    def __init__(
        self, root: Path, revision: str, places: Mapping[str, str] | None = None
    ) -> None:
        self._root = root
        self._revision = revision
        self._places = places

    def programs(self, without: str) -> list[tuple[Identity, Reader]]:
        files = self._git("ls-tree", "-r", "--name-only", self._revision).decode()
        return programs_in(
            self._root,
            files.splitlines(),
            lambda file: self._git("show", f"{self._revision}:./{file}").decode(),
            without,
        )

    def state_of(self, program: Identity) -> str | None:
        held = self._git("ls-tree", self._revision, program.path)
        if not held:
            return None
        installed = [
            file.stat().st_mtime_ns if file.exists() else None
            for environment in ENVIRONMENTS
            for name in INSTALLED
            for file in [self._root / program.path / environment / name]
        ]
        told = [program.model_dump_json(), held, self._loose(), installed, _reader()]
        return sha256(repr(told).encode()).hexdigest()

    @contextmanager
    def checked_out(self, program: Identity) -> Iterator[Path]:
        with tempfile.TemporaryDirectory() as folder:
            into = Path(folder)
            loose = [name for name, _ in self._loose()]
            packed = self._git("archive", self._revision, program.path, *loose)
            with tarfile.open(fileobj=io.BytesIO(packed)) as archive:
                archive.extractall(into, filter="data")
            for environment in ENVIRONMENTS:
                installed = self._root / program.path / environment
                if installed.is_dir():
                    (into / program.path / environment).symlink_to(installed.resolve())
            yield into

    def _loose(self) -> list[tuple[str, str]]:
        beside = self._git(
            "ls-tree", "--format=%(objecttype) %(objectname) %(path)", self._revision
        ).decode()
        return [
            (name, content)
            for line in beside.splitlines()
            for kind, content, name in [line.split(" ", maxsplit=2)]
            if kind == "blob"
        ]

    def _git(self, *command: str) -> bytes:
        return git(*command, folder=self._root, places=self._places)


@contextmanager
def tree_of_the_folder(root: Path) -> Iterator[Tree]:
    index, objects = (
        Path(
            git("rev-parse", "--path-format=absolute", "--git-path", each, folder=root)
            .decode()
            .strip()
        )
        for each in ("index", "objects")
    )
    with tempfile.TemporaryDirectory() as folder:
        places = {
            "GIT_INDEX_FILE": f"{folder}/index",
            "GIT_OBJECT_DIRECTORY": folder,
            "GIT_ALTERNATE_OBJECT_DIRECTORIES": str(objects),
        }
        if index.exists():
            shutil.copy2(index, places["GIT_INDEX_FILE"])
        git("add", "--all", ".", folder=root, places=places)
        tree = git("write-tree", folder=root, places=places).decode().strip()
        yield Tree(root, tree, places)
