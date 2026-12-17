from typing import Literal

from pydantic import BaseModel, ConfigDict

type Change = Literal["added", "removed", "changed"]
type ModuleKind = Literal["package", "file", "library"]
type SymbolKind = Literal[
    "class", "protocol", "model", "enumeration", "function", "type", "constant"
]
type RelationKind = Literal["inheritance", "realization", "composition", "association"]


class _Written(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)


class Module(_Written):
    id: str
    name: str
    parent: str | None
    kind: ModuleKind
    path: str
    file: str = ""
    level: int | None = None
    interface: list[str] = []
    change: Change | None = None


class Parameter(_Written):
    name: str
    type: str
    default: str


class Member(_Written):
    name: str
    type: str
    is_public: bool
    change: Change | None = None


class Method(_Written):
    name: str
    parameters: list[Parameter]
    returns: str
    is_public: bool
    change: Change | None = None


class Source(_Written):
    path: str
    line: int
    text: str


class Symbol(_Written):
    id: str
    module: str
    name: str
    kind: SymbolKind
    is_public: bool
    parameters: list[Parameter] = []
    returns: str = ""
    type: str = ""
    fields: list[Member] = []
    methods: list[Method] = []
    bases: list[str] = []
    source: Source
    change: Change | None = None


class Dependency(_Written):
    source: str
    target: str
    imports: list[Source]
    symbols: list[str] = []
    breaks: list[str] = []
    change: Change | None = None


class Relation(_Written):
    source: str
    target: str
    kind: RelationKind
    label: str
    multiplicity: str
    wiring: list[Source] = []
    change: Change | None = None


class Forbidden(_Written):
    source: str
    target: str
    rules: list[str]


class Breaking(_Written):
    symbol: str
    member: str = ""


class Rule(_Written):
    id: str
    name: str
    kind: str
    definition: str
    modules: list[str]
    allowed: list[str] = []
    is_kept: bool
    violations: list[list[Source]] = []
    breaking: list[Breaking] = []
    change: Change | None = None


class Endpoint(_Written):
    method: str
    path: str
    module: str
    source: Source


class Identity(_Written):
    id: str
    name: str
    path: str
    rules_file: str


class Program(Identity):
    modules: list[Module]
    symbols: list[Symbol]
    dependencies: list[Dependency]
    relations: list[Relation]
    rules: list[Rule]
    forbidden: list[Forbidden] = []
    serves: list[Endpoint] = []
    requests: list[Endpoint] = []
    change: Change | None = None


class Structure(_Written):
    programs: list[Program]
    base: str | None = None
    since: str | None = None
