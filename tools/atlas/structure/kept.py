import os
from compression import zstd
from typing import TYPE_CHECKING

from structure.document import Program

if TYPE_CHECKING:
    from collections.abc import Callable
    from pathlib import Path

NEWEST = 24


class Kept:
    def __init__(self, folder: Path) -> None:
        self._folder = folder

    def read(
        self,
        state: str,
        read: Callable[[], Program],
        is_still: Callable[[], bool],
    ) -> Program:
        file = self._folder / f"{state}.json.zst"
        try:
            kept = Program.model_validate_json(zstd.decompress(file.read_bytes()))
        except OSError, EOFError, zstd.ZstdError, ValueError:
            program = read()
            if is_still():
                self._keep(file, program)
            return program
        file.touch()
        return kept

    def _keep(self, file: Path, program: Program) -> None:
        self._folder.mkdir(parents=True, exist_ok=True)
        whole = file.with_suffix(f".{os.getpid()}")
        whole.write_bytes(zstd.compress(program.model_dump_json().encode()))
        whole.replace(file)
        for old in sorted(self._folder.iterdir(), key=_used, reverse=True)[NEWEST:]:
            old.unlink(missing_ok=True)


def _used(file: Path) -> float:
    try:
        return file.stat().st_mtime
    except FileNotFoundError:
        return 0
