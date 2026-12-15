import ast
import json
import subprocess
import sys
from collections import defaultdict
from contextlib import contextmanager, redirect_stdout
from itertools import takewhile
from pathlib import Path
from typing import TYPE_CHECKING, Any

import griffe
import importlinter.api
from importlinter.application import use_cases
from importlinter.application.user_options import UserOptions
from importlinter.contracts.layers import Layer, LayersContract
from importlinter.domain import fields, helpers
from importlinter.domain.imports import Module as Named
from importlinter.domain.imports import ModuleExpression

from structure.document import (
    Breaking,
    Dependency,
    Endpoint,
    Forbidden,
    Identity,
    Member,
    Method,
    Module,
    Parameter,
    Program,
    Relation,
    Rule,
    Source,
    Symbol,
    SymbolKind,
)
from structure.own_rules import CONTRACT_TYPES, own_types

if TYPE_CHECKING:
    from collections.abc import Iterator, Mapping

    from grimp import ImportGraph
    from importlinter.application.ports.reporting import Report
    from importlinter.domain.contract import Contract, ContractCheck

ROOT_MODELS = frozenset({"pydantic.RootModel", "pydantic.root_model.RootModel"})
MODELS = frozenset({"pydantic.BaseModel", "pydantic.main.BaseModel", *ROOT_MODELS})
ROOT = "root"
ENUMERATIONS = frozenset(
    {"enum.Enum", "enum.StrEnum", "enum.IntEnum", "enum.Flag", "enum.IntFlag"}
)
PROTOCOLS = frozenset({"typing.Protocol", "typing_extensions.Protocol"})
CALLABLES = frozenset({"collections.abc.Callable", "typing.Callable"})
POSITIONAL = frozenset(
    {griffe.ParameterKind.positional_only, griffe.ParameterKind.positional_or_keyword}
)
COLLECTIONS = frozenset(
    {
        "list",
        "set",
        "frozenset",
        "tuple",
        "dict",
        "Sequence",
        "Mapping",
        "Iterable",
        "Collection",
    }
)
CONFIGURATION = "pyproject.toml"
OWN_RULES = Path(__file__).with_name("own_rules.py")
ENVIRONMENT = Path(".venv") / "bin" / "python"
TESTS = "tests"
UNNAMED_OPTIONS = frozenset({"name", "type", "id"})
HTTP_METHODS = frozenset({"get", "post", "put", "patch", "delete"})
ONE = ""
OPTIONAL = "0..1"
MANY = "*"

type Link = tuple[str, str]
type Chain = tuple[Link, ...]
type Names = Mapping[str, ast.expr]
type Callee = griffe.Class | griffe.Function


def read(folder: Path, identity: Identity) -> Program:
    configured = UserOptions(
        **importlinter.api.read_configuration(str(folder / CONFIGURATION))
    )
    own = own_types(configured)
    options = UserOptions(
        session_options={
            key: value
            for key, value in configured.session_options.items()
            if key != CONTRACT_TYPES
        },
        contracts_options=[
            each for each in configured.contracts_options if each["type"] not in own
        ],
    )
    roots: list[str] = options.session_options["root_packages"]
    with _importable(folder):
        report = _checked(options)
    code = _Code(identity, _loaded(folder, roots))
    checks = list(report.get_contracts_and_checks())
    rules = [_rule(code, report.graph, contract, check) for contract, check in checks]
    owned = [_own_rule(code, each) for each in _own_checks(folder)] if own else []
    broken: dict[Link, list[str]] = defaultdict(list)
    for rule, (_, check) in zip(rules, checks, strict=True):
        for direct, *rest in set(_chains(check.metadata)):
            if not rest:
                broken[direct].append(rule.id)
    levels = {
        module: level
        for contract, _ in checks
        for module, level in _levels(contract).items()
    }
    tests = code.tested(folder / TESTS)
    forbidden = _forbidden(
        code, report.graph, [each for each, _ in checks], roots, set(levels)
    )
    return Program(
        **identity.model_dump(),
        modules=code.modules(levels, _libraries(report.graph, roots))
        + code.tests_module(tests),
        symbols=code.symbols(),
        dependencies=_dependencies(code, report.graph, roots, broken) + tests,
        forbidden=forbidden,
        relations=code.relations(),
        rules=rules + owned,
        serves=code.serves(),
    )


@contextmanager
def _importable(folder: Path) -> Iterator[None]:
    sys.path.insert(0, str(folder))
    try:
        yield
    finally:
        sys.path.remove(str(folder))


def _checked(options: UserOptions) -> Report:
    use_cases._register_built_in_contract_types()
    with redirect_stdout(sys.stderr):
        return use_cases.create_report(options, cache_dir=None)


def _loaded(folder: Path, roots: list[str]) -> list[griffe.Module]:
    loader = griffe.GriffeLoader(search_paths=[folder])
    modules = [loader.load(root) for root in roots]
    loader.resolve_aliases(external=False)
    return [module for module in modules if isinstance(module, griffe.Module)]


class _Code:
    def __init__(self, identity: Identity, roots: list[griffe.Module]) -> None:
        self._identity = identity
        self._modules = [module for root in roots for module in _within(root)]
        self._roots = {root.path for root in roots}

    def id_of(self, local: str) -> str:
        return f"{self._identity.id}:{local}"

    def breaking(self, dotted: str) -> Breaking:
        paths = {module.path for module in self._modules}
        parts = dotted.split(".")
        cut = next(
            (
                index
                for index in range(len(parts) - 1, 0, -1)
                if ".".join(parts[:index]) in paths
            ),
            len(parts) - 1,
        )
        named, *member = parts[cut:] or [dotted]
        return Breaking(
            symbol=self.id_of(f"{'.'.join(parts[:cut])}:{named}"),
            member=".".join(member),
        )

    def tested(self, folder: Path) -> list[Dependency]:
        imports: dict[str, list[Source]] = defaultdict(list)
        symbols: dict[str, list[str]] = defaultdict(list)
        for file in sorted(folder.rglob("*.py")) if folder.is_dir() else []:
            lines = file.read_text().splitlines()
            where = (
                f"{self._identity.path}/{TESTS}/{file.relative_to(folder).as_posix()}"
            )
            for node in ast.walk(ast.parse("\n".join(lines))):
                if not isinstance(node, ast.Import | ast.ImportFrom):
                    continue
                for target, used in self._imported_by(node):
                    imports[target].append(
                        Source(
                            path=where,
                            line=node.lineno,
                            text=lines[node.lineno - 1].strip(),
                        )
                    )
                    symbols[target].extend(
                        each for each in used if each not in symbols[target]
                    )
        return [
            Dependency(
                source=self.id_of(TESTS),
                target=target,
                imports=found,
                symbols=symbols[target],
            )
            for target, found in imports.items()
        ]

    def tests_module(self, tests: list[Dependency]) -> list[Module]:
        return (
            [
                Module(
                    id=self.id_of(TESTS),
                    name=TESTS,
                    parent=None,
                    kind="tests",
                    path=f"{self._identity.path}/{TESTS}",
                )
            ]
            if tests
            else []
        )

    def _imported_by(
        self, node: ast.Import | ast.ImportFrom
    ) -> Iterator[tuple[str, list[str]]]:
        ours = {module.path for module in self._modules}
        match node:
            case ast.ImportFrom(module=str(imported), names=names) if imported in ours:
                yield (
                    self.id_of(imported),
                    [
                        self._symbol_id(found)
                        for alias in names
                        for found in [
                            self._definition(
                                f"{imported}.{alias.name}", self._modules[0]
                            )
                        ]
                        if found is not None and not isinstance(found, griffe.Module)
                    ],
                )
            case ast.Import(names=names):
                for alias in names:
                    if alias.name in ours:
                        yield self.id_of(alias.name), []
            case _:
                return

    def imported(self, importer: str, imported: str) -> list[str]:
        module = next(each for each in self._modules if each.path == importer)
        return [
            self._symbol_id(target)
            for member in module.members.values()
            if isinstance(member, griffe.Alias)
            and (
                member.target_path == imported
                or member.target_path.startswith(f"{imported}.")
            )
            for target in [_resolved(member)]
            if target is not None
        ]

    def file_of(self, dotted: str) -> str:
        for module in self._modules:
            if module.path == dotted:
                return self._file(module)
        message = f"{dotted} is in the import graph but griffe did not read it"
        raise LookupError(message)

    def modules(self, levels: dict[str, int], libraries: list[str]) -> list[Module]:
        return [
            Module(
                id=self.id_of(module.path),
                name=module.name,
                parent=None
                if module.parent is None
                else self.id_of(module.parent.path),
                kind="package" if module.is_init_module else "file",
                path=self._folder(module)
                if module.is_init_module
                else self._file(module),
                level=levels.get(module.path),
                interface=[self._symbol_id(each) for each in _interface(module)],
            )
            for module in self._modules
        ] + [
            Module(
                id=self.id_of(library),
                name=library,
                parent=None,
                kind="library",
                path="",
            )
            for library in libraries
        ]

    def serves(self) -> list[Endpoint]:
        return [
            Endpoint(
                method=method,
                path=path,
                module=self.id_of(module.path),
                source=Source(
                    path=self._file(module), line=line, text=f"{method} {path}"
                ),
            )
            for module in self._modules
            for line, method, path in _routes(ast.parse("\n".join(module.lines)))
        ]

    def symbols(self) -> list[Symbol]:
        return [
            self._symbol(each) for module in self._modules for each in _defined(module)
        ]

    def relations(self) -> list[Relation]:
        merged: dict[tuple[str, str, str, str], Relation] = {}
        for relation in [*self._in_classes(), *self._in_calls()]:
            key = (relation.source, relation.target, relation.kind, relation.label)
            known = merged.get(key)
            merged[key] = (
                relation
                if known is None
                else known.model_copy(
                    update={"wiring": [*known.wiring, *relation.wiring]}
                )
            )
        return list(merged.values())

    def _in_classes(self) -> Iterator[Relation]:
        for module in self._modules:
            for each in _defined(module):
                if isinstance(each, griffe.Class):
                    yield from self._relations_of(each)

    def _in_calls(self) -> Iterator[Relation]:
        for module in self._modules:
            for call, names in _calls(ast.parse("\n".join(module.lines)), {}):
                yield from self._plugged(module, call, names)

    def _plugged(
        self, module: griffe.Module, call: ast.Call, names: Names
    ) -> Iterator[Relation]:
        callee = self._named(module, call.func)
        if callee is None:
            return
        for parameter, argument in _arguments(callee, call):
            port = self._port(parameter, _owner(callee))
            adapter = self._adapter(module, argument, names)
            if port is None or adapter is None:
                continue
            target, label = port
            yield Relation(
                source=self._symbol_id(_owner(adapter)),
                target=self._symbol_id(target),
                kind="realization",
                label=label,
                multiplicity="",
                wiring=[
                    Source(
                        path=self._file(module),
                        line=argument.lineno,
                        text=module.lines[argument.lineno - 1].strip(),
                    )
                ],
            )

    def _port(
        self, parameter: griffe.Parameter, callee: Callee
    ) -> tuple[Callee, str] | None:
        if parameter.annotation is None:
            return None
        canonical = _canonical(parameter.annotation)
        if canonical in CALLABLES:
            return callee, parameter.name
        declared = self._definition(canonical, callee)
        if isinstance(declared, griffe.Class) and self._kind(declared) == "protocol":
            return declared, ""
        return None

    def _adapter(
        self, module: griffe.Module, expression: ast.expr, names: Names
    ) -> Callee | None:
        match expression:
            case ast.Name(id=name) if name in names:
                others = {key: value for key, value in names.items() if key != name}
                return self._adapter(module, names[name], others)
            case ast.Name():
                return self._named(module, expression)
            case ast.Attribute(value=inner):
                named = self._named(module, expression)
                return self._adapter(module, inner, names) if named is None else named
            case ast.Call(func=inner):
                return self._adapter(module, inner, names)
            case _:
                return None

    def _named(self, module: griffe.Module, expression: ast.expr) -> Callee | None:
        dotted = _dotted(expression)
        if dotted is None:
            return None
        first, _, rest = dotted.partition(".")
        member = module.members.get(first)
        if member is None:
            return None
        start = member.target_path if isinstance(member, griffe.Alias) else member.path
        found = self._definition(f"{start}.{rest}" if rest else start, module)
        return found if isinstance(found, griffe.Class | griffe.Function) else None

    def _symbol(self, defined: griffe.Object) -> Symbol:
        if defined.lineno is None:
            message = f"griffe gave {defined.path} no line"
            raise ValueError(message)
        source = Source(
            path=self._file(defined.module), line=defined.lineno, text=defined.source
        )
        base = {
            "id": self._symbol_id(defined),
            "module": self.id_of(defined.module.path),
            "name": defined.name,
            "is_public": defined.is_public,
            "source": source,
        }
        match defined:
            case griffe.Class():
                constructor = defined.members.get("__init__")
                return Symbol(
                    **base,
                    kind=self._kind(defined),
                    parameters=_parameters(constructor)
                    if isinstance(constructor, griffe.Function)
                    else [],
                    fields=[
                        Member(name=name, type=_text(annotation), is_public=is_public)
                        for name, annotation, is_public in _held(defined)
                    ],
                    methods=[
                        Method(
                            name=member.name,
                            parameters=_parameters(member),
                            returns=_text(member.returns),
                            is_public=member.is_public,
                        )
                        for member in defined.members.values()
                        if isinstance(member, griffe.Function)
                        and member.name != "__init__"
                    ],
                    bases=[_text(base) for base in defined.bases],
                )
            case griffe.Function():
                return Symbol(
                    **base,
                    kind="function",
                    parameters=_parameters(defined),
                    returns=_text(defined.returns),
                )
            case griffe.TypeAlias():
                return Symbol(**base, kind="type", type=_text(defined.value))
            case _:
                return Symbol(
                    **base,
                    kind="constant",
                    type=_text(getattr(defined, "annotation", None)),
                )

    def _kind(self, defined: griffe.Class) -> SymbolKind:
        for base in defined.bases:
            canonical = _canonical(base)
            if canonical in MODELS:
                return "model"
            if canonical in ENUMERATIONS:
                return "enumeration"
            if canonical in PROTOCOLS:
                return "protocol"
            inherited = self._definition(canonical, defined)
            if isinstance(inherited, griffe.Class) and self._kind(inherited) in {
                "model",
                "enumeration",
            }:
                return self._kind(inherited)
        return "class"

    def _relations_of(self, defined: griffe.Class) -> Iterator[Relation]:
        source = self._symbol_id(defined)
        for base in defined.bases:
            target = self._definition(_canonical(base), defined)
            if isinstance(target, griffe.Class):
                kind = (
                    "realization" if self._kind(target) == "protocol" else "inheritance"
                )
                yield Relation(
                    source=source,
                    target=self._symbol_id(target),
                    kind=kind,
                    label="",
                    multiplicity="",
                )
        for name, annotation, _ in _held(defined):
            if not isinstance(annotation, griffe.Expr):
                continue
            for target, multiplicity in self._reached(annotation, defined):
                if target is defined:
                    continue
                kind = (
                    "association"
                    if self._kind(target) in {"enumeration", "protocol"}
                    else "composition"
                )
                yield Relation(
                    source=source,
                    target=self._symbol_id(target),
                    kind=kind,
                    label=name,
                    multiplicity=multiplicity,
                )

    def _reached(
        self,
        expression: griffe.Expr,
        near: griffe.Object,
        multiplicity: str = ONE,
        seen: frozenset[str] = frozenset(),
    ) -> Iterator[tuple[griffe.Class, str]]:
        for canonical, each in _mentioned(expression, multiplicity):
            target = self._definition(canonical, near)
            if isinstance(target, griffe.Class):
                yield target, each
            elif (
                isinstance(target, griffe.TypeAlias | griffe.Attribute)
                and isinstance(target.value, griffe.Expr)
                and target.path not in seen
            ):
                yield from self._reached(
                    target.value, target, each, seen | {target.path}
                )

    def _definition(self, canonical: str, near: griffe.Object) -> griffe.Object | None:
        if canonical.split(".", maxsplit=1)[0] not in self._roots:
            return None
        try:
            found = near.modules_collection.get_member(canonical)
        except KeyError, ValueError, griffe.AliasResolutionError:
            return None
        target = found.final_target if isinstance(found, griffe.Alias) else found
        return target if isinstance(target, griffe.Object) else None

    def _symbol_id(self, defined: griffe.Object) -> str:
        return self.id_of(f"{defined.module.path}:{defined.name}")

    def _file(self, module: griffe.Module) -> str:
        return f"{self._identity.path}/{module.relative_package_filepath.as_posix()}"

    def _folder(self, module: griffe.Module) -> str:
        folder = module.relative_package_filepath.parent
        return f"{self._identity.path}/{folder.as_posix()}"


def _within(module: griffe.Module) -> Iterator[griffe.Module]:
    yield module
    for child in module.modules.values():
        if isinstance(child, griffe.Module):
            yield from _within(child)


def _defined(module: griffe.Module) -> Iterator[griffe.Object]:
    for name, member in module.members.items():
        if isinstance(member, griffe.Alias | griffe.Module) or name.startswith("__"):
            continue
        yield member


def _interface(module: griffe.Module) -> Iterator[griffe.Object]:
    if module.exports is None:
        yield from (member for member in _defined(module) if member.is_public)
        return
    for name in module.exports:
        member = module.members.get(str(name))
        target = member.final_target if isinstance(member, griffe.Alias) else member
        if isinstance(target, griffe.Object) and not isinstance(target, griffe.Module):
            yield target


def _calls(node: ast.AST, names: Names) -> Iterator[tuple[ast.Call, Names]]:
    if isinstance(node, ast.Module | ast.FunctionDef | ast.AsyncFunctionDef):
        names = {**names, **_assigned(node.body)}
    if isinstance(node, ast.Call):
        yield node, names
    for child in ast.iter_child_nodes(node):
        yield from _calls(child, names)


def _routes(tree: ast.Module) -> list[tuple[int, str, str]]:
    return sorted(
        (decorator.lineno, method.upper(), path)
        for node in ast.walk(tree)
        if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef)
        for decorator in node.decorator_list
        for method, path in [_route(decorator)]
        if method in HTTP_METHODS and path.startswith("/")
    )


def _route(decorator: ast.expr) -> tuple[str, str]:
    match decorator:
        case ast.Call(
            func=ast.Attribute(attr=method), args=[ast.Constant(value=str(path)), *_]
        ):
            return method, path
        case _:
            return "", ""


def _assigned(body: list[ast.stmt]) -> dict[str, ast.expr]:
    assigned: dict[str, ast.expr] = {}
    for statement in body:
        match statement:
            case (
                ast.Assign(targets=[ast.Name(id=name)], value=value)
                | ast.AnnAssign(target=ast.Name(id=name), value=ast.expr() as value)
            ):
                assigned[name] = value
            case _:
                continue
    return assigned


def _dotted(expression: ast.expr) -> str | None:
    match expression:
        case ast.Name(id=name):
            return name
        case ast.Attribute(value=value, attr=attribute):
            head = _dotted(value)
            return None if head is None else f"{head}.{attribute}"
        case _:
            return None


def _resolved(alias: griffe.Alias) -> griffe.Object | None:
    try:
        target = alias.final_target
    except griffe.AliasResolutionError, griffe.CyclicAliasError:
        return None
    return (
        target
        if isinstance(target, griffe.Object) and not isinstance(target, griffe.Module)
        else None
    )


def _owner(found: Callee) -> Callee:
    return found.parent if isinstance(found.parent, griffe.Class) else found


def _arguments(
    callee: Callee, call: ast.Call
) -> Iterator[tuple[griffe.Parameter, ast.expr]]:
    function = (
        callee.members.get("__init__") if isinstance(callee, griffe.Class) else callee
    )
    if not isinstance(function, griffe.Function):
        return
    parameters = [
        parameter
        for index, parameter in enumerate(function.parameters)
        if not (index == 0 and parameter.name in {"self", "cls"})
    ]
    yield from zip(
        [each for each in parameters if each.kind in POSITIONAL],
        takewhile(lambda each: not isinstance(each, ast.Starred), call.args),
        strict=False,
    )
    named = {parameter.name: parameter for parameter in parameters}
    for keyword in call.keywords:
        if keyword.arg in named:
            yield named[keyword.arg], keyword.value


def _parameters(function: griffe.Function) -> list[Parameter]:
    stars = {
        griffe.ParameterKind.var_positional: "*",
        griffe.ParameterKind.var_keyword: "**",
    }
    return [
        Parameter(
            name=f"{stars.get(parameter.kind, '')}{parameter.name}",
            type=_text(parameter.annotation),
            default=_text(parameter.default),
        )
        for index, parameter in enumerate(function.parameters)
        if not (index == 0 and parameter.name in {"self", "cls"})
    ]


def _text(value: str | griffe.Expr | None) -> str:
    return "" if value is None else str(value)


def _held(
    defined: griffe.Class,
) -> Iterator[tuple[str, str | griffe.Expr | None, bool]]:
    for member in defined.members.values():
        if isinstance(member, griffe.Attribute):
            yield member.name, member.annotation, member.is_public
    for base in defined.bases:
        if isinstance(base, griffe.ExprSubscript) and _canonical(base) in ROOT_MODELS:
            yield ROOT, base.slice, True


def _canonical(expression: str | griffe.Expr) -> str:
    match expression:
        case griffe.ExprSubscript(left=left):
            return _canonical(left)
        case griffe.ExprName() | griffe.ExprAttribute():
            return expression.canonical_path
        case _:
            return str(expression)


def _mentioned(
    expression: str | griffe.Expr, multiplicity: str = ONE
) -> Iterator[tuple[str, str]]:
    match expression:
        case griffe.ExprName() | griffe.ExprAttribute():
            yield expression.canonical_path, multiplicity
        case griffe.ExprSubscript(left=left, slice=inner):
            head = _canonical(left).rpartition(".")[2]
            if head == "Literal":
                return
            if head in COLLECTIONS:
                yield from _mentioned(inner, MANY)
            elif head == "Optional":
                yield from _mentioned(
                    inner, OPTIONAL if multiplicity == ONE else multiplicity
                )
            elif head == "Annotated" and isinstance(inner, griffe.ExprTuple):
                yield from _mentioned(inner.elements[0], multiplicity)
            else:
                yield from _mentioned(left, multiplicity)
                yield from _mentioned(inner, multiplicity)
        case griffe.ExprBinOp(left=left, operator="|", right=right):
            is_optional = "None" in {str(left), str(right)}
            inner = OPTIONAL if is_optional and multiplicity == ONE else multiplicity
            yield from _mentioned(left, inner)
            yield from _mentioned(right, inner)
        case griffe.ExprTuple(elements=elements):
            for element in elements:
                yield from _mentioned(element, multiplicity)
        case _:
            return


def _levels(contract: Contract) -> dict[str, int]:
    if not isinstance(contract, LayersContract):
        return {}
    containers = [
        each.expression
        for each in _parsed(contract, "containers")
        if isinstance(each, ModuleExpression)
    ] or [""]
    layers = [each for each in _parsed(contract, "layers") if isinstance(each, Layer)]
    return {
        f"{container}.{tail.name}" if container else tail.name: level
        for level, layer in enumerate(layers)
        for tail in layer.module_tails
        for container in containers
    }


def _parsed(contract: Contract, name: str) -> list[object]:
    value = vars(contract).get(name)
    return list(value) if isinstance(value, list | set | tuple) else []


def _rule(
    code: _Code, graph: ImportGraph, contract: Contract, check: ContractCheck
) -> Rule:
    options = contract.contract_options
    named = {key: value for key, value in options.items() if key not in UNNAMED_OPTIONS}
    return Rule(
        id=code.id_of(contract.name),
        name=contract.name,
        kind=str(options["type"]),
        definition="\n".join(
            f"{key}: {_listed(value)}" for key, value in named.items()
        ),
        modules=sorted(code.id_of(module) for module in _named(contract, graph)),
        allowed=sorted(
            code.id_of(module.name)
            for module in helpers.module_expressions_to_modules(
                graph,
                [
                    each
                    for each in _parsed(contract, "allowed_importers")
                    if isinstance(each, ModuleExpression)
                ],
            )
        ),
        is_kept=check.kept,
        violations=[
            [source for link in chain for source in _imports(code, graph, *link)]
            for chain in dict.fromkeys(_chains(check.metadata))
        ],
    )


def _own_checks(folder: Path) -> list[dict[str, Any]]:
    python = folder / ENVIRONMENT
    if not python.is_file():
        message = f"{folder} checks its own rules with {python}: run uv sync there"
        raise FileNotFoundError(message)
    done = subprocess.run(
        [str(python), str(OWN_RULES)],
        cwd=folder,
        check=True,
        capture_output=True,
        text=True,
    )
    checks: list[dict[str, Any]] = json.loads(done.stdout)
    return checks


def _own_rule(code: _Code, check: Mapping[str, Any]) -> Rule:
    options: dict[str, str] = check["options"]
    package = options.get("package")
    return Rule(
        id=code.id_of(options["name"]),
        name=options["name"],
        kind=options["type"],
        definition="\n".join(
            f"{key}: {value}"
            for key, value in options.items()
            if key not in UNNAMED_OPTIONS
        ),
        modules=[] if package is None else [code.id_of(package)],
        is_kept=check["kept"],
        breaking=[code.breaking(dotted) for dotted in check["breaking"]],
    )


def _listed(value: object) -> str:
    return ", ".join(value) if isinstance(value, list) else str(value)


def _named(contract: Contract, graph: ImportGraph) -> set[str]:
    values = [
        value
        for name, field in _declared(contract)
        if isinstance(field, fields.ListField | fields.SetField)
        for value in _parsed(contract, name)
    ]
    expressed = helpers.module_expressions_to_modules(
        graph, [value for value in values if isinstance(value, ModuleExpression)]
    )
    named = {value.name for value in values if isinstance(value, Named)} | {
        module.name for module in expressed
    }
    return named | (set(_levels(contract)) & graph.modules)


def _declared(contract: Contract) -> list[tuple[str, object]]:
    return [
        (name, field)
        for kind in reversed(type(contract).__mro__)
        for name, field in vars(kind).items()
        if isinstance(field, fields.Field)
    ]


def _chains(value: object) -> Iterator[Chain]:
    match value:
        case {"chain": list(chain)}:
            yield tuple(link for item in chain for link in _link(item))
        case {"importer": str(), "imported": str(), "line_numbers": _}:
            yield tuple(_link(value))
        case dict():
            for item in value.values():
                yield from _chains(item)
        case list() | tuple() | set() | frozenset():
            for item in value:
                yield from _chains(item)
        case str() | int() | float() | bool() | None:
            return
        case _ if hasattr(value, "__dict__"):
            yield from _chains(vars(value))
        case _:
            return


def _link(value: object) -> Iterator[Link]:
    match value:
        case {"importer": str(importer), "imported": str(imported)}:
            yield importer, imported
        case _:
            return


def _imports(
    code: _Code, graph: ImportGraph, importer: str, imported: str
) -> list[Source]:
    return [
        Source(
            path=code.file_of(importer),
            line=detail["line_number"],
            text=detail["line_contents"],
        )
        for detail in graph.get_import_details(importer=importer, imported=imported)
    ]


def _forbidden(
    code: _Code,
    graph: ImportGraph,
    contracts: list[Contract],
    roots: list[str],
    levelled: set[str],
) -> list[Forbidden]:
    ours = sorted(module for module in graph.modules if _is_ours(module, roots))
    sources = [
        module
        for module in ours
        if module.rpartition(".")[0] in roots or module in levelled
    ]
    found: list[Forbidden] = []
    for source in sources:
        for target in ours:
            if _inside(target, source) or _inside(source, target):
                continue
            breaking = _breaking(graph, contracts, source, target)
            if breaking:
                found.append(
                    Forbidden(
                        source=code.id_of(source),
                        target=code.id_of(target),
                        rules=[code.id_of(contract.name) for contract in breaking],
                    )
                )
    return found


def _inside(module: str, container: str) -> bool:
    return module == container or module.startswith(f"{container}.")


def _breaking(
    graph: ImportGraph, contracts: list[Contract], source: str, target: str
) -> list[Contract]:
    exists = graph.direct_import_exists(importer=source, imported=target)
    if not exists:
        graph.add_import(
            importer=source, imported=target, line_number=0, line_contents=""
        )
    try:
        return [
            contract
            for contract in contracts
            if any(
                (source, target) in chain
                for chain in _chains(contract.check(graph, verbose=False).metadata)
            )
        ]
    finally:
        if not exists:
            graph.remove_import(importer=source, imported=target)


def _is_ours(module: str, roots: list[str]) -> bool:
    return any(module == root or module.startswith(f"{root}.") for root in roots)


def _library(module: str) -> str | None:
    top = module.partition(".")[0]
    return None if top in sys.stdlib_module_names else top


def _libraries(graph: ImportGraph, roots: list[str]) -> list[str]:
    return sorted(
        {
            library
            for module in graph.modules
            if not _is_ours(module, roots)
            for library in [_library(module)]
            if library is not None
        }
    )


def _dependencies(
    code: _Code, graph: ImportGraph, roots: list[str], broken: dict[Link, list[str]]
) -> list[Dependency]:
    found: list[Dependency] = []
    for importer in sorted(
        module for module in graph.modules if _is_ours(module, roots)
    ):
        for imported in sorted(graph.find_modules_directly_imported_by(importer)):
            target = imported if _is_ours(imported, roots) else _library(imported)
            if target is None:
                continue
            found.append(
                Dependency(
                    source=code.id_of(importer),
                    target=code.id_of(target),
                    imports=_imports(code, graph, importer, imported),
                    symbols=code.imported(importer, imported),
                    breaks=sorted(broken.get((importer, imported), [])),
                )
            )
    return found
