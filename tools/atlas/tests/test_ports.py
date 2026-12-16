from typing import TYPE_CHECKING

import pytest

from structure import describe
from tests.checkout import TOOL, written

if TYPE_CHECKING:
    from structure.document import Program, Structure

BACKEND = {
    "pyproject.toml": """
[tool.importlinter]
root_packages = ["src"]

[[tool.importlinter.contracts]]
name = "Layers"
type = "layers"
containers = ["src"]
layers = ["main", "api | infra", "core"]
""",
    "src/__init__.py": "",
    "src/main.py": """
from src.api import create_app
from src.core import Members
from src.infra import Authentication, Stored


def compose() -> None:
    stored = Stored()
    create_app(
        Members(stored),
        authenticate=Authentication().authenticate,
        clock=lambda: 0,
    )
""",
    "src/api/__init__.py": """
from collections.abc import Callable

from src.core import Members


def create_app(
    members: Members,
    authenticate: Callable[[str], str | None],
    clock: Callable[[], int],
) -> None:
    def check(token: str) -> str | None:
        return authenticate(token)

    members.start(check)
""",
    "src/core/__init__.py": """
from collections.abc import Callable
from typing import Protocol


class Repository(Protocol):
    def get(self, day: str) -> str | None: ...


class Members:
    def __init__(self, repository: Repository) -> None:
        self._repository = repository

    def start(self, check: Callable[[str], str | None]) -> None: ...
""",
    "src/infra/__init__.py": """
from src.infra.stored import Stored
from src.infra.user import Authentication

__all__ = ["Authentication", "Stored"]
""",
    "src/infra/stored.py": """
from src.core import Repository


class Stored(Repository):
    def get(self, day: str) -> str | None:
        return None
""",
    "src/infra/user.py": """
class Authentication:
    def authenticate(self, token: str) -> str | None:
        return token or None
""",
}

APP = {
    "tsconfig.json": """{
  "compilerOptions": {
    "strict": true,
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "preserve",
    "noEmit": true
  },
  "include": ["src"]
}
""",
    ".dependency-cruiser.cjs": """module.exports = {
  forbidden: [],
  options: { tsConfig: { fileName: 'tsconfig.json' } },
}
""",
    "src/jsx.d.ts": "declare namespace JSX {\n  type Element = unknown\n}\n",
    "src/identity/index.ts": """export class Identity {
  getToken = async (): Promise<string> => 'token'
}
""",
    "src/backend/index.ts": """export function Backend({
  getToken,
}: {
  getToken: () => Promise<string>
}): unknown {
  new Interceptors().use(anonymous)
  return connect(getToken)
}

export class Interceptors {
  use(fn: () => Promise<string>): void {
    void fn
  }
}

async function anonymous(): Promise<string> {
  return ''
}

export function connect(getToken: () => Promise<string>): unknown {
  return getToken
}
""",
    "src/main.tsx": """import { Backend, connect } from './backend'
import { Identity } from './identity'

const identity = new Identity()
connect(identity.getToken)

export const main = <Backend getToken={identity.getToken} />
""",
}


@pytest.fixture(scope="module")
def described(tmp_path_factory: pytest.TempPathFactory) -> Structure:
    code = tmp_path_factory.mktemp("checkout")
    written(code / "backend", BACKEND)
    app = written(code / "app", APP)
    (app / "node_modules").symlink_to(TOOL / "node_modules")
    return describe(code)


def realized(structure: Structure, identity: str) -> set[tuple[object, ...]]:
    found: Program = next(each for each in structure.programs if each.id == identity)
    return {
        (
            relation.source.rpartition(":")[2],
            relation.target.rpartition(":")[2],
            relation.label,
            tuple((each.path, each.line, each.text) for each in relation.wiring),
        )
        for relation in found.relations
        if relation.kind == "realization"
    }


def test_an_adapter_realizes_the_port_it_is_plugged_into_where_it_is_plugged(
    described: Structure,
) -> None:
    assert realized(described, "backend") == {
        (
            "Stored",
            "Repository",
            "",
            (("backend/src/main.py", 9, "Members(stored),"),),
        ),
        (
            "Authentication",
            "create_app",
            "authenticate",
            (
                (
                    "backend/src/main.py",
                    10,
                    "authenticate=Authentication().authenticate,",
                ),
            ),
        ),
    }


def test_an_app_adapter_realizes_the_function_it_is_passed_as(
    described: Structure,
) -> None:
    assert realized(described, "app") == {
        (
            "Identity",
            "connect",
            "getToken",
            (("app/src/main.tsx", 5, "connect(identity.getToken)"),),
        ),
        (
            "Identity",
            "Backend",
            "getToken",
            (
                (
                    "app/src/main.tsx",
                    7,
                    "export const main = <Backend getToken={identity.getToken} />",
                ),
            ),
        ),
    }
