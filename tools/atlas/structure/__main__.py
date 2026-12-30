import argparse
import json
import signal
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from functools import partial
from pathlib import Path
from typing import TYPE_CHECKING

from pydantic.json_schema import GenerateJsonSchema

from structure import Structure, compare, describe
from structure.describe import programs_of
from structure.kept import Kept
from structure.tree import Tree, git, tree_of_the_folder

if TYPE_CHECKING:
    from collections.abc import Callable, Iterator
    from concurrent.futures import Executor, Future

    from structure.document import Identity, Program

TOOL = Path(__file__).resolve().parent.parent
KEPT = TOOL / "node_modules" / ".cache" / "atlas"
AT_ONCE = 4


class _Untitled(GenerateJsonSchema):
    def field_title_should_be_set(self, _: object) -> bool:
        return False


def _repository_of(folder: Path) -> Path:
    return Path(git("rev-parse", "--show-toplevel", folder=folder).decode().strip())


def _itself_in(root: Path) -> str:
    return TOOL.relative_to(root).as_posix() if TOOL.is_relative_to(root) else ""


def _named(base: str, root: Path) -> str:
    if not base.endswith("/HEAD"):
        return base
    return git("rev-parse", "--abbrev-ref", base, folder=root).decode().strip()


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


def _read_at(tree: Tree, program: Identity) -> Program:
    with tree.checked_out(program) as folder:
        described = subprocess.run(
            [sys.executable, "-m", "structure", str(folder)],
            cwd=TOOL,
            check=True,
            stdout=subprocess.PIPE,
        )
    return next(
        each
        for each in Structure.model_validate_json(described.stdout).programs
        if each.id == program.id
    )


class _Reading:
    def __init__(self, root: Path, pool: Executor) -> None:
        self._root = root
        self._pool = pool
        self._kept = Kept(KEPT)
        self._started: dict[str, Future[Program]] = {}

    def here(self, tree: Tree) -> list[Future[Program]]:
        return [
            self._start(
                tree,
                identity,
                partial(read, self._root / identity.path),
                partial(self._is_still, identity),
            )
            for identity, read in programs_of(self._root, _itself_in(self._root))
        ]

    def at(self, tree: Tree) -> list[Future[Program]]:
        return [
            self._start(tree, identity, partial(_read_at, tree), lambda _: True)
            for identity, _ in tree.programs(_itself_in(self._root))
        ]

    def _is_still(self, identity: Identity, state: str) -> bool:
        with tree_of_the_folder(self._root) as now:
            return now.state_of(identity) == state

    def _start(
        self,
        tree: Tree,
        identity: Identity,
        read: Callable[[Identity], Program],
        is_still: Callable[[str], bool],
    ) -> Future[Program]:
        state = tree.state_of(identity)
        if state is None:
            return self._pool.submit(read, identity)
        if state not in self._started:
            self._started[state] = self._pool.submit(
                self._kept.read,
                state,
                partial(read, identity),
                partial(is_still, state),
            )
        return self._started[state]


@contextmanager
def _readers() -> Iterator[Executor]:
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
    with ThreadPoolExecutor(AT_ONCE) as pool:
        try:
            yield pool
        except BaseException:
            pool.shutdown(wait=False, cancel_futures=True)
            raise


def _structure(reading: list[Future[Program]]) -> Structure:
    return Structure(programs=[each.result() for each in reading])


def _described(root: Path, head: str | None, base: str | None) -> Structure:
    with tree_of_the_folder(root) as copy, _readers() as pool:
        reading = _Reading(root, pool)
        here = reading.here(copy) if head is None else reading.at(Tree(root, head))
        if base is None:
            return _structure(here)
        since = git("merge-base", head or "HEAD", base, folder=root).decode().strip()
        old = reading.at(Tree(root, since))
        return compare(
            _structure(here),
            _structure(old),
            f"{_named(base, root)} · {since[:7]}",
            since,
        )


if arguments.schema:
    json.dump(
        Structure.model_json_schema(mode="serialization", schema_generator=_Untitled),
        sys.stdout,
    )
else:
    root = (arguments.root or _repository_of(Path.cwd())).resolve()
    structure = (
        describe(root, _itself_in(root))
        if arguments.base is None and arguments.head is None
        else _described(root, arguments.head, arguments.base)
    )
    sys.stdout.write(structure.model_dump_json())
