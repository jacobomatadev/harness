from pathlib import Path
from typing import TYPE_CHECKING

from structure import python, typescript
from structure.document import Identity, Structure

if TYPE_CHECKING:
    from collections.abc import Callable, Iterable, Iterator

    from structure.document import Program

type Reader = Callable[[Path, Identity], Program]

RULES_OF: tuple[tuple[str, Reader], ...] = (
    (".dependency-cruiser.cjs", typescript.read),
    (".dependency-cruiser.js", typescript.read),
    (".dependency-cruiser.mjs", typescript.read),
    (".dependency-cruiser.json", typescript.read),
    ("pyproject.toml", python.read),
)
PYTHON_RULES = "[tool.importlinter]"
SKIPPED = frozenset({"node_modules"})


def programs_in(
    root: Path, files: Iterable[str], text: Callable[[str], str], without: str
) -> list[tuple[Identity, Reader]]:
    found: dict[str, tuple[Reader, str]] = {}
    for file in files:
        folder, _, name = file.rpartition("/")
        for rules, reader in RULES_OF:
            if (
                name == rules
                and folder not in ("", without)
                and (reader is not python.read or PYTHON_RULES in text(file))
            ):
                found[folder] = (reader, file)
    return [
        (
            Identity(id=folder, name=Path(folder).name, path=folder, rules_file=file),
            reader,
        )
        for folder, (reader, file) in sorted(found.items())
        if (root / folder).is_dir()
    ]


def _files(root: Path) -> Iterator[str]:
    for folder, folders, files in root.walk():
        folders[:] = [
            each for each in folders if not each.startswith(".") and each not in SKIPPED
        ]
        for file in files:
            yield (folder / file).relative_to(root).as_posix()


def programs_of(root: Path, without: str = "") -> list[tuple[Identity, Reader]]:
    return programs_in(
        root, _files(root), lambda file: (root / file).read_text(), without
    )


def describe(root: Path, without: str = "") -> Structure:
    return Structure(
        programs=[
            read(root / identity.path, identity)
            for identity, read in programs_of(root, without)
        ]
    )
