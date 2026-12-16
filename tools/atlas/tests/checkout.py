from pathlib import Path

TOOL = Path(__file__).resolve().parent.parent

BACKEND = {
    "pyproject.toml": """
[tool.importlinter]
root_packages = ["src"]

[[tool.importlinter.contracts]]
name = "Dependencies point one way"
type = "layers"
containers = ["src"]
layers = ["main", "api", "core", "areas"]

[[tool.importlinter.contracts]]
name = "Only core knows the features"
type = "protected"
protected_modules = ["src.areas"]
allowed_importers = ["src.core"]
""",
    "src/__init__.py": "",
    "src/main.py": """
from src.api import create_app
from src.core import Members


def compose() -> None:
    create_app(Members())
""",
    "src/api/__init__.py": """
from src.areas.books import Book
from src.core import Members


def create_app(members: Members, revision: str = "local") -> Book:
    return members.borrowed(revision)
""",
    "src/api/routes.py": """
from src.core import Members


def routed(router: Router, members: Members) -> None:
    @router.get("/members/{name}")
    def member(name: str) -> None:
        members.borrowed(name)

    @router.put("/members/{name}/lent", status_code=204)
    def lend(name: str) -> None: ...
""",
    "src/core/__init__.py": """
from src.core.member import Member, Members

__all__ = ["Member", "Members"]
""",
    "src/core/member.py": """
from typing import Protocol

from pydantic import BaseModel

from src.areas import books


class Repository(Protocol):
    def get(self, day: str) -> Member | None: ...


class Member(BaseModel):
    lent: list[Copy]


class Copy(BaseModel):
    data: books.Book | None = None


class Members:
    def borrowed(self, revision: str) -> books.Book:
        return books.Book(pages=float(len(revision)))

    def _forget(self) -> None: ...
""",
    "tests/test_app.py": """
from src.api import create_app


def test_it_starts() -> None:
    create_app
""",
    "src/areas/__init__.py": "",
    "src/areas/books/__init__.py": """
from src.areas.books.shelf import Book

__all__ = ["Book"]
""",
    "src/areas/books/shelf.py": """
from enum import StrEnum

from pydantic import BaseModel


class Cover(StrEnum):
    BAD = "bad"
    GOOD = "good"


class Book(BaseModel):
    pages: float
    cover: Cover | None = None
""",
}

APP = {
    "tsconfig.json": """{
  "compilerOptions": {
    "strict": true,
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noEmit": true
  },
  "include": ["src", "tests"]
}
""",
    ".dependency-cruiser.cjs": """module.exports = {
  forbidden: [
    {
      name: 'only-the-interface-of-a-module',
      severity: 'error',
      from: { path: '^src/main' },
      to: { path: '^src/[^/]+/', pathNot: '^src/[^/]+/index\\\\.ts$' },
    },
    {
      name: 'tests-use-only-interfaces',
      severity: 'error',
      from: { path: '^tests/' },
      to: { path: '^src/[^/]+/', pathNot: '^src/[^/]+/index\\\\.ts$' },
    },
  ],
  options: { tsConfig: { fileName: 'tsconfig.json' } },
}
""",
    "src/main.ts": """import { Widget } from './feature'
import { inner } from './feature/widget'

export const widget = new Widget(inner(2))
""",
    "src/feature/index.ts": "export { Widget, type Size } from './widget'\n",
    "src/feature/remote.ts": """declare const client: {
  get(options: { url: string }): Promise<unknown>
}

export const member = (name: string) =>
  client.get({ url: '/members/{id}', query: name })
""",
    "tests/widget.test.ts": """import { inner } from '../src/feature/widget'

inner(1)
""",
    "src/feature/widget.ts": """export type Size = { width: number; height?: number }

export class Widget {
  readonly #size: Size

  constructor(size: Size) {
    this.#size = size
  }

  area(scale = 1): number {
    return this.#size.width * scale
  }
}

export function inner(width: number): Size {
  return { width }
}
""",
}


def written(folder: Path, files: dict[str, str]) -> Path:
    for name, text in files.items():
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        (folder / name).write_text(text.lstrip("\n"))
    return folder


def code_of(folder: Path) -> Path:
    code = folder / "programs"
    written(code / "backend", BACKEND)
    app = written(code / "app", APP)
    (app / "node_modules").symlink_to(TOOL / "node_modules")
    return code
