from typing import TYPE_CHECKING

import pytest

from structure import describe
from tests.checkout import BACKEND, TOOL, code_of, written

if TYPE_CHECKING:
    from pathlib import Path

    from structure.document import Program, Structure


@pytest.fixture(scope="module")
def described(tmp_path_factory: pytest.TempPathFactory) -> Structure:
    return describe(code_of(tmp_path_factory.mktemp("checkout")))


def program(structure: Structure, identity: str) -> Program:
    return next(each for each in structure.programs if each.id == identity)


def test_the_levels_are_those_of_the_layers_contract(described: Structure) -> None:
    levels = {
        module.name: module.level for module in program(described, "backend").modules
    }

    assert (levels["main"], levels["api"], levels["core"], levels["areas"]) == (
        0,
        1,
        2,
        3,
    )


def test_a_package_offers_what_it_exports_where_it_is_defined(
    described: Structure,
) -> None:
    core = next(
        module
        for module in program(described, "backend").modules
        if module.name == "core"
    )

    assert core.interface == [
        "backend:src.core.member:Member",
        "backend:src.core.member:Members",
    ]


def test_an_import_that_breaks_a_contract_names_it_with_its_line(
    described: Structure,
) -> None:
    backend = program(described, "backend")
    broken = [dependency for dependency in backend.dependencies if dependency.breaks]

    assert [(each.source, each.target, each.breaks) for each in broken] == [
        (
            "backend:src.api",
            "backend:src.areas.books",
            ["backend:Only core knows the features"],
        )
    ]
    assert [(each.path, each.line) for each in broken[0].imports] == [
        ("backend/src/api/__init__.py", 1)
    ]
    assert {rule.name: rule.is_kept for rule in backend.rules} == {
        "Dependencies point one way": True,
        "Only core knows the features": False,
    }


def test_the_data_model_relates_its_models_with_their_multiplicity(
    described: Structure,
) -> None:
    backend = program(described, "backend")
    kinds = {symbol.name: symbol.kind for symbol in backend.symbols}

    assert (
        kinds["Member"],
        kinds["Cover"],
        kinds["Repository"],
        kinds["Members"],
    ) == (
        "model",
        "enumeration",
        "protocol",
        "class",
    )
    assert {
        (
            relation.source.rpartition(":")[2],
            relation.kind,
            relation.target.rpartition(":")[2],
            relation.multiplicity,
        )
        for relation in backend.relations
    } == {
        ("Member", "composition", "Copy", "*"),
        ("Copy", "composition", "Book", "0..1"),
        ("Book", "association", "Cover", "0..1"),
    }


def test_an_import_names_the_symbols_it_uses(described: Structure) -> None:
    used = {
        (each.source, each.target): each.symbols
        for structure in described.programs
        for each in structure.dependencies
    }

    assert used["backend:src.api", "backend:src.core"] == [
        "backend:src.core.member:Members"
    ]
    assert used["backend:src.api", "backend:src.areas.books"] == [
        "backend:src.areas.books.shelf:Book"
    ]
    assert used["app:src/main", "app:src/feature"] == ["app:src/feature/widget:Widget"]
    assert used["app:src/main", "app:src/feature/widget"] == [
        "app:src/feature/widget:inner"
    ]


def test_the_rules_say_which_imports_they_forbid_and_who_may(
    described: Structure,
) -> None:
    backend = program(described, "backend")
    forbidden = {(each.source, each.target): each.rules for each in backend.forbidden}
    allowed = {rule.name: rule.allowed for rule in backend.rules}

    assert forbidden["backend:src.core", "backend:src.api"] == [
        "backend:Dependencies point one way"
    ]
    assert forbidden["backend:src.main", "backend:src.areas"] == [
        "backend:Only core knows the features"
    ]
    assert ("backend:src.core", "backend:src.areas") not in forbidden
    assert allowed["Only core knows the features"] == ["backend:src.core"]

    app = program(described, "app")
    app_forbidden = {(each.source, each.target): each.rules for each in app.forbidden}
    assert app_forbidden["app:src/main", "app:src/feature/widget"] == [
        "app:only-the-interface-of-a-module"
    ]
    assert ("app:src/main", "app:src/feature") not in app_forbidden


def test_a_function_shows_its_parameters_and_what_it_returns(
    described: Structure,
) -> None:
    create_app = next(
        symbol
        for symbol in program(described, "backend").symbols
        if symbol.name == "create_app"
    )

    assert [(each.name, each.type, each.default) for each in create_app.parameters] == [
        ("members", "Members", ""),
        ("revision", "str", "'local'"),
    ]
    assert create_app.returns == "Book"


def test_a_class_keeps_its_private_methods_apart(described: Structure) -> None:
    members = next(
        symbol
        for symbol in program(described, "backend").symbols
        if symbol.name == "Members"
    )

    assert [(method.name, method.is_public) for method in members.methods] == [
        ("borrowed", True),
        ("_forget", False),
    ]


def test_an_app_folder_offers_what_its_index_exports(described: Structure) -> None:
    feature = next(
        module
        for module in program(described, "app").modules
        if module.id == "app:src/feature"
    )

    assert feature.interface == [
        "app:src/feature/widget:Widget",
        "app:src/feature/widget:Size",
    ]


def test_a_module_names_the_file_to_read_and_a_program_the_file_of_its_rules(
    described: Structure,
) -> None:
    files = {
        module.id: module.file
        for identity in ("backend", "app")
        for module in program(described, identity).modules
    }

    assert (
        files["backend:src.core"],
        files["backend:src.core.member"],
        files["app:src/feature"],
        files["app:src/feature/widget"],
        program(described, "backend").rules_file,
        program(described, "app").rules_file,
    ) == (
        "backend/src/core/__init__.py",
        "backend/src/core/member.py",
        "app/src/feature/index.ts",
        "app/src/feature/widget.ts",
        "backend/pyproject.toml",
        "app/.dependency-cruiser.cjs",
    )


def test_an_app_import_that_breaks_a_rule_names_it(described: Structure) -> None:
    app = program(described, "app")

    assert [
        (each.source, each.target, each.breaks)
        for each in app.dependencies
        if each.breaks
    ] == [
        (
            "app:src/main",
            "app:src/feature/widget",
            ["app:only-the-interface-of-a-module"],
        ),
    ]
    assert [(rule.name, rule.is_kept) for rule in app.rules] == [
        ("only-the-interface-of-a-module", False),
        ("tests-use-only-interfaces", False),
    ]


def test_an_app_class_shows_how_it_is_built_and_used(described: Structure) -> None:
    widget = next(
        symbol
        for symbol in program(described, "app").symbols
        if symbol.name == "Widget"
    )

    assert [(each.name, each.type) for each in widget.parameters] == [("size", "Size")]
    assert [(each.name, each.is_public) for each in widget.fields] == [("#size", False)]
    assert [
        (each.name, [(p.name, p.default) for p in each.parameters], each.returns)
        for each in widget.methods
    ] == [("area", [("scale", "1")], "number")]


def test_a_program_missing_from_the_checkout_is_left_out(tmp_path: Path) -> None:
    written(tmp_path / "backend", BACKEND)

    assert [each.id for each in describe(tmp_path).programs] == ["backend"]


LAYERED = {
    "pyproject.toml": """
[tool.importlinter]
root_packages = ["src"]

[[tool.importlinter.contracts]]
name = "Layers"
type = "layers"
containers = ["src"]
layers = ["high", "middle", "low"]
""",
    "src/__init__.py": "",
    "src/helper.py": "import src.high\n",
    "src/high/__init__.py": "",
    "src/middle/__init__.py": "",
    "src/middle/part.py": "",
    "src/low/__init__.py": "",
    "src/low/direct.py": "import src.middle.part\n",
    "src/low/indirect.py": "import src.helper\n",
}


def test_only_an_import_that_breaks_a_rule_by_itself_is_drawn_red(
    tmp_path: Path,
) -> None:
    written(tmp_path / "backend", LAYERED)
    backend = program(describe(tmp_path), "backend")
    rule = backend.rules[0]

    assert [
        (each.source, each.target) for each in backend.dependencies if each.breaks
    ] == [("backend:src.low.direct", "backend:src.middle.part")]
    assert sorted(
        [(each.path, each.text) for each in chain] for chain in rule.violations
    ) == [
        [
            ("backend/src/low/direct.py", "import src.middle.part"),
        ],
        [
            ("backend/src/low/indirect.py", "import src.helper"),
            ("backend/src/helper.py", "import src.high"),
        ],
    ]


def test_an_app_rule_broken_outside_the_map_shows_where(described: Structure) -> None:
    rule = next(
        each
        for each in program(described, "app").rules
        if each.name == "tests-use-only-interfaces"
    )

    assert [
        [(each.path, each.line) for each in chain] for chain in rule.violations
    ] == [[("app/tests/widget.test.ts", 1)]]


def test_the_tests_stay_out_of_what_is_drawn(described: Structure) -> None:
    modules = [
        module.id for structure in described.programs for module in structure.modules
    ]
    callers = {
        each.source
        for structure in described.programs
        for each in structure.dependencies
    }

    assert [each for each in modules if each.endswith(":tests")] == []
    assert [each for each in callers if each.endswith(":tests")] == []


FEATURES = {
    "pyproject.toml": """
[tool.importlinter]
root_packages = ["src"]

[[tool.importlinter.contracts]]
name = "Features depend one way"
type = "layers"
containers = ["src.areas"]
layers = ["loans | books", "purpose"]
""",
    "src/__init__.py": "",
    "src/areas/__init__.py": "",
    "src/areas/loans/__init__.py": "",
    "src/areas/books/__init__.py": "import src.areas.purpose\n",
    "src/areas/purpose/__init__.py": "",
}


def test_independent_siblings_of_a_levelled_container_may_not_import_each_other(
    tmp_path: Path,
) -> None:
    written(tmp_path / "backend", FEATURES)

    [backend] = describe(tmp_path).programs
    forbidden = {(each.source, each.target) for each in backend.forbidden}

    assert ("backend:src.areas.loans", "backend:src.areas.books") in forbidden
    assert ("backend:src.areas.books", "backend:src.areas.loans") in forbidden
    assert (
        "backend:src.areas.books",
        "backend:src.areas.purpose",
    ) not in forbidden


ALIASED = {
    "pyproject.toml": """
[tool.importlinter]
root_packages = ["src"]
""",
    "src/__init__.py": "",
    "src/model.py": """
from typing import Annotated

from pydantic import AfterValidator, BaseModel


class Book(BaseModel):
    pages: float


class Loan(BaseModel):
    name: str


type Data = Annotated[Book | Loan, "tagged"]

Loans = Annotated[list[Loan], AfterValidator(lambda loans: loans)]


class Copy(BaseModel):
    data: Data
    loans: Loans | None = None
""",
}


def test_a_field_typed_by_an_alias_relates_to_what_the_alias_names(
    tmp_path: Path,
) -> None:
    written(tmp_path / "backend", ALIASED)

    [backend] = describe(tmp_path).programs

    assert [
        (each.target.rpartition(":")[2], each.label, each.multiplicity)
        for each in backend.relations
        if each.source == "backend:src.model:Copy"
    ] == [("Book", "data", ""), ("Loan", "data", ""), ("Loan", "loans", "*")]


ROOTED = {
    "pyproject.toml": """
[tool.importlinter]
root_packages = ["src"]
""",
    "src/__init__.py": "",
    "src/model.py": """
from enum import StrEnum, auto

from pydantic import BaseModel, RootModel


class Key(StrEnum):
    BOOK = auto()


class Policy(BaseModel):
    every: int


class Policies(RootModel[dict[Key, Policy]]):
    pass
""",
}


def test_a_root_model_is_a_model_whose_root_relates_to_what_it_holds(
    tmp_path: Path,
) -> None:
    written(tmp_path / "backend", ROOTED)

    [backend] = describe(tmp_path).programs
    policies = next(each for each in backend.symbols if each.name == "Policies")

    assert (policies.kind, [(each.name, each.type) for each in policies.fields]) == (
        "model",
        [("root", "dict[Key, Policy]")],
    )
    assert [
        (each.target.rpartition(":")[2], each.kind, each.label, each.multiplicity)
        for each in backend.relations
        if each.source == "backend:src.model:Policies"
    ] == [
        ("Key", "association", "root", "*"),
        ("Policy", "composition", "root", "*"),
    ]


OWN_RULES = {
    "pyproject.toml": """
[tool.importlinter]
root_packages = ["src"]
contract_types = ["named: own.Named"]

[[tool.importlinter.contracts]]
name = "Holders are named"
type = "named"
consensus = "unanimous"
source = "docs/names.md#holders"
""",
    "own.py": """
from importlinter import Contract, ContractCheck, fields


class Named(Contract):
    consensus = fields.StringField()
    source = fields.StringField()

    def check(self, graph, verbose):
        breaking = ["src.model.Holder", "src.model.Holder.save"]
        return ContractCheck(
            kept=False, metadata={"breaking": [{"symbol": each} for each in breaking]}
        )

    def render_broken_contract(self, check):
        pass
""",
    "src/__init__.py": "",
    "src/model.py": """
class Holder:
    def save(self) -> None: ...
""",
}


def test_a_rule_the_program_defines_is_checked_in_its_own_environment(
    tmp_path: Path,
) -> None:
    folder = tmp_path / "backend"
    written(folder, OWN_RULES)
    (folder / ".venv").symlink_to(TOOL / ".venv")

    [backend] = describe(tmp_path).programs
    [rule] = backend.rules

    assert (rule.name, rule.is_kept, rule.definition) == (
        "Holders are named",
        False,
        "consensus: unanimous\nsource: docs/names.md#holders",
    )
    assert [(each.symbol, each.member) for each in rule.breaking] == [
        ("backend:src.model:Holder", ""),
        ("backend:src.model:Holder", "save"),
    ]


def test_a_program_tells_the_routes_it_serves_and_the_ones_it_requests(
    described: Structure,
) -> None:
    served = program(described, "backend").serves
    requested = program(described, "app").requests

    assert [(each.method, each.path, each.module) for each in served] == [
        ("GET", "/members/{name}", "backend:src.api.routes"),
        ("PUT", "/members/{name}/lent", "backend:src.api.routes"),
    ]
    assert [(each.method, each.path, each.module) for each in requested] == [
        ("GET", "/members/{id}", "app:src/feature/remote"),
    ]
    assert (served[0].source.line, served[0].source.text) == (
        5,
        "GET /members/{name}",
    )
    assert (requested[0].source.line, requested[0].source.text) == (
        6,
        "GET /members/{id}",
    )


IGNORING = {
    "pyproject.toml": """
[tool.importlinter]
root_packages = ["src"]

[[tool.importlinter.contracts]]
name = "Dependencies point one way"
type = "layers"
containers = ["src"]
layers = ["main", "core"]
ignore_imports = ["src.core -> src.main"]

[[tool.importlinter.contracts]]
name = "No cycles"
type = "acyclic_siblings"
ancestors = ["src"]
ignore_imports = ["src.core -> src.main"]
""",
    "src/__init__.py": "",
    "src/main.py": "import src.core\n",
    "src/core.py": "import src.main\n",
    "src/extra.py": "",
}


def test_an_import_the_rules_ignore_is_drawn_and_breaks_nothing(
    tmp_path: Path,
) -> None:
    written(tmp_path / "backend", IGNORING)

    backend = program(describe(tmp_path), "backend")

    assert ("backend:src.core", "backend:src.main", []) in [
        (each.source, each.target, each.breaks) for each in backend.dependencies
    ]
    assert all(rule.is_kept for rule in backend.rules)
