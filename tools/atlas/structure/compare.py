from typing import TYPE_CHECKING

from structure.document import (
    Dependency,
    Member,
    Method,
    Module,
    Program,
    Relation,
    Rule,
    Structure,
    Symbol,
)

if TYPE_CHECKING:
    from collections.abc import Callable, Hashable

    from pydantic import BaseModel


def compare(here: Structure, base: Structure, base_name: str, since: str) -> Structure:
    before = {program.id: program for program in base.programs}
    now = {program.id for program in here.programs}
    return Structure(
        programs=[
            _program(program, before[program.id])
            if program.id in before
            else program.model_copy(update={"change": "added"})
            for program in here.programs
        ]
        + [
            program.model_copy(update={"change": "removed"})
            for program in base.programs
            if program.id not in now
        ],
        base=base_name,
        since=since,
    )


def _program(here: Program, old: Program) -> Program:
    declared = {_by_declaration(each): each for each in old.symbols}
    return here.model_copy(
        update={
            "modules": _marked(here.modules, old.modules, _by_id, _same_module),
            "symbols": [
                _symbol(symbol, declared.get(_by_declaration(symbol)))
                for symbol in _marked(
                    here.symbols, old.symbols, _by_declaration, _same_symbol
                )
            ],
            "dependencies": _marked(
                here.dependencies, old.dependencies, _by_ends, _same_breaks
            ),
            "relations": _marked(
                here.relations, old.relations, _by_relation, _same_multiplicity
            ),
            "rules": _marked(here.rules, old.rules, _by_id, _same_rule),
        }
    )


def _symbol(symbol: Symbol, base: Symbol | None) -> Symbol:
    if symbol.change != "changed" or base is None:
        return symbol
    return symbol.model_copy(
        update={
            "fields": _marked(symbol.fields, base.fields, _by_name, _same_member),
            "methods": _marked(symbol.methods, base.methods, _by_name, _same_method),
        }
    )


def _marked[T: BaseModel](
    here: list[T],
    base: list[T],
    key: Callable[[T], Hashable],
    same: Callable[[T, T], bool],
) -> list[T]:
    before = {key(each): each for each in base}
    now = {key(each) for each in here}
    return [
        each.model_copy(update={"change": _change(each, before.get(key(each)), same)})
        for each in here
    ] + [
        each.model_copy(update={"change": "removed"})
        for each in base
        if key(each) not in now
    ]


def _change[T](each: T, before: T | None, same: Callable[[T, T], bool]) -> str | None:
    if before is None:
        return "added"
    return None if same(each, before) else "changed"


def _by_id(each: Module | Rule) -> Hashable:
    return each.id


def _by_declaration(each: Symbol) -> Hashable:
    return (each.id, each.kind)


def _by_name(each: Member | Method) -> Hashable:
    return each.name


def _by_ends(each: Dependency) -> Hashable:
    return (each.source, each.target)


def _by_relation(each: Relation) -> Hashable:
    return (each.source, each.target, each.kind, each.label)


def _same_module(here: Module, base: Module) -> bool:
    return (here.kind, here.level, here.interface) == (
        base.kind,
        base.level,
        base.interface,
    )


def _same_symbol(here: Symbol, base: Symbol) -> bool:
    return (
        here.kind,
        here.parameters,
        here.returns,
        here.type,
        here.fields,
        here.methods,
        here.bases,
    ) == (
        base.kind,
        base.parameters,
        base.returns,
        base.type,
        base.fields,
        base.methods,
        base.bases,
    )


def _same_member(here: Member, base: Member) -> bool:
    return (here.type, here.is_public) == (base.type, base.is_public)


def _same_method(here: Method, base: Method) -> bool:
    shape = {"parameters", "returns", "is_public"}
    return here.model_dump(include=shape) == base.model_dump(include=shape)


def _same_breaks(here: Dependency, base: Dependency) -> bool:
    return here.breaks == base.breaks


def _same_multiplicity(here: Relation, base: Relation) -> bool:
    return here.multiplicity == base.multiplicity


def _same_rule(here: Rule, base: Rule) -> bool:
    return (here.definition, here.is_kept, here.breaking) == (
        base.definition,
        base.is_kept,
        base.breaking,
    )
