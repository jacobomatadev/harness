import type {
  Change,
  Dependency,
  Endpoint,
  Module,
  Program,
  Relation,
  RelationKind,
  Rule,
  Source,
  Structure,
  Symbol,
} from '../structure/document.ts'
import type { Lens, View } from './view.ts'
import {
  INDEPENDENT,
  onlyOf,
  ruleText,
  SAME_BAND,
  shortType,
  TIERS,
  UP,
} from './words.ts'

export interface Row {
  text: string
  type: string
  symbol: string | null
  kind: Symbol['kind'] | 'method' | null
  isPublic: boolean
  change: Change | null
  broken: Rule[]
}

export interface Band {
  level: number
  title: string
}

export interface ProgramNode {
  kind: 'program'
  id: string
  program: Program
  bands: Band[]
  walls: [string, string][]
  children: Node[]
}

export interface ModuleNode {
  kind: 'module'
  id: string
  module: Module
  title: string
  isExpanded: boolean
  isExpandable: boolean
  rows: Row[]
  types: Tag[]
  needs: Tag[]
  operationCount: number
  implementationLines: number
  breaksInside: number
  partition: number | null
  isQuiet: boolean
  libraries: Library[]
  guard: string[]
  isSealed: boolean
  refusal: string | null
  bands: Band[]
  walls: [string, string][]
  children: Node[]
}

export interface Tag {
  symbol: string
  name: string
  kind: Symbol['kind']
}

export interface Library {
  id: string
  name: string
  isConfined: boolean
  isBroken: boolean
}

export interface CardNode {
  kind: 'card'
  id: string
  title: string
  symbol: Symbol | null
  rows: Row[]
  partition: number | null
  isQuiet: boolean
  broken: Rule[]
}

export interface TestsNode {
  kind: 'tests'
  id: string
  module: Module
  partition: number | null
  isQuiet: boolean
}

export type Node = ProgramNode | ModuleNode | CardNode | TestsNode

export interface Arrow {
  id: string
  from: string
  to: string
  kind: 'dependency' | 'request' | RelationKind
  label: string
  multiplicity: string
  imports: Source[]
  realizes: Relation[]
  symbols: string[]
  isFromRoot: boolean
  breaks: string[]
  change: Change | null
  isQuiet: boolean
}

export interface Scene {
  programs: ProgramNode[]
  arrows: Arrow[]
}

const MODEL_KINDS = new Set<Symbol['kind']>(['model', 'enumeration'])
const TYPE_KINDS = new Set<Symbol['kind']>([
  'model',
  'enumeration',
  'type',
  'constant',
])
const CARD_KINDS = new Set<Symbol['kind']>([
  'class',
  'protocol',
  'model',
  'enumeration',
  'type',
])
export const MEMBERS = '#members'

export interface Request {
  source: string
  served: Endpoint
}

export class Code {
  readonly modules: ReadonlyMap<string, Module>
  readonly symbols: ReadonlyMap<string, Symbol>
  readonly programs: readonly Program[]
  readonly base: string | null
  readonly rules: readonly Rule[]
  readonly dependencies: readonly Dependency[]
  readonly relations: readonly Relation[]
  readonly requests: readonly Request[]
  readonly compositionRoots: ReadonlySet<string>
  readonly #children: ReadonlyMap<string, Module[]>
  readonly #symbolsOf: ReadonlyMap<string, Symbol[]>
  readonly #forbidden: ReadonlyMap<string, readonly string[]>
  readonly #broken: ReadonlyMap<string, Rule[]>

  constructor(structure: Structure) {
    this.programs = structure.programs
    this.base = structure.base
    this.rules = structure.programs.flatMap((program) => program.rules)
    this.dependencies = structure.programs.flatMap(
      (program) => program.dependencies,
    )
    this.relations = structure.programs.flatMap((program) => program.relations)
    this.requests = requestsBetween(structure.programs)
    this.#broken = Map.groupBy(
      this.rules.flatMap((rule) =>
        rule.breaking.map((each) => ({
          key: `${each.symbol}#${each.member}`,
          rule,
        })),
      ),
      ({ key }) => key,
    )
      .entries()
      .reduce(
        (found, [key, each]) =>
          found.set(
            key,
            each.map(({ rule }) => rule),
          ),
        new Map<string, Rule[]>(),
      )
    const modules = structure.programs.flatMap((program) => program.modules)
    const symbols = structure.programs.flatMap((program) => program.symbols)
    this.modules = new Map(modules.map((module) => [module.id, module]))
    const wired = new Set(
      this.relations.flatMap((relation) =>
        relation.wiring.map((source) => source.path),
      ),
    )
    this.symbols = new Map(symbols.map((symbol) => [symbol.id, symbol]))
    this.#children = Map.groupBy(modules, (module) => module.parent ?? '')
    this.#symbolsOf = Map.groupBy(symbols, (symbol) => symbol.module)
    this.#forbidden = new Map(
      structure.programs.flatMap((program) =>
        program.forbidden.map((each) => [
          `${each.source}→${each.target}`,
          each.rules,
        ]),
      ),
    )
    this.compositionRoots = new Set([
      ...modules
        .filter((module) => wired.has(module.path))
        .map((module) => module.id),
      ...this.programs
        .flatMap((program) => this.topOf(program))
        .filter((module) => !this.#isImported(module))
        .map((module) => module.id),
    ])
  }

  #isImported(module: Module): boolean {
    const inside = new Set([
      module.id,
      ...this.within(module.id).map((each) => each.id),
    ])

    return this.dependencies.some(
      (dependency) =>
        inside.has(dependency.target) &&
        !inside.has(dependency.source) &&
        !this.isTest(dependency.source),
    )
  }

  childrenOf(id: string): Module[] {
    return this.#children.get(id) ?? []
  }

  symbolsOf(id: string): Symbol[] {
    return this.#symbolsOf.get(id) ?? []
  }

  programOf(id: string): Program | undefined {
    return this.programs.find((program) =>
      program.modules.some((module) => module.id === id),
    )
  }

  topOf(program: Program): Module[] {
    const roots = program.modules.filter(
      (module) =>
        module.parent === null &&
        module.kind !== 'library' &&
        module.kind !== 'tests',
    )
    const [only] = roots

    return roots.length === 1 && only !== undefined
      ? this.childrenOf(only.id)
      : roots
  }

  ancestorsOf(id: string): string[] {
    const chain: string[] = []
    for (
      let module = this.modules.get(id);
      module?.parent != null;
      module = this.modules.get(module.parent)
    ) {
      chain.push(module.parent)
    }

    return chain
  }

  chainOf(id: string): string[] {
    const symbol = this.symbols.get(id)
    const module = id.endsWith(MEMBERS)
      ? id.slice(0, -MEMBERS.length)
      : (symbol?.module ?? id)
    const program = this.programOf(module)?.id
    const modules = [module, ...this.ancestorsOf(module)]

    return [
      ...(program === undefined ? [] : [program]),
      ...modules.reverse(),
      ...(module === id ? [] : [id]),
    ]
  }

  within(id: string): Module[] {
    return this.childrenOf(id).flatMap((child) => [
      child,
      ...this.within(child.id),
    ])
  }

  interfaceOf(module: Module): Symbol[] {
    return module.interface.flatMap((id) => this.symbols.get(id) ?? [])
  }

  hiddenIn(module: Module): Symbol[] {
    const offered = new Set(module.interface)

    return this.#definedIn(module).filter((symbol) => !offered.has(symbol.id))
  }

  implementationLines(module: Module): number {
    return this.#definedIn(module).reduce(
      (lines, symbol) => lines + symbol.source.text.split('\n').length,
      0,
    )
  }

  #definedIn(module: Module): Symbol[] {
    return [module, ...this.within(module.id)].flatMap((each) =>
      this.symbolsOf(each.id),
    )
  }

  librariesOf(module: Module): Library[] {
    const inside = new Set([
      module.id,
      ...this.within(module.id).map((each) => each.id),
    ])
    const around = new Set([...inside, ...this.ancestorsOf(module.id)])
    const rules = this.programOf(module.id)?.rules ?? []
    const used = Map.groupBy(
      this.dependencies.filter(
        (dependency) =>
          inside.has(dependency.source) && this.isLibrary(dependency.target),
      ),
      (dependency) => dependency.target,
    )

    return [...used]
      .flatMap(([id, dependencies]): Library[] => {
        const library = this.modules.get(id)
        const naming = rules.filter((rule) => rule.modules.includes(id))
        if (library === undefined || naming.length === 0) return []

        return [
          {
            id,
            name: library.name,
            isConfined: naming.some((rule) =>
              rule.modules.some((each) => around.has(each)),
            ),
            isBroken: dependencies.some(
              (dependency) => dependency.breaks.length > 0,
            ),
          },
        ]
      })
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  portsOf(module: Module): Tag[] {
    const inside = new Set([
      module.id,
      ...this.within(module.id).map((each) => each.id),
    ])
    const ports = this.relations.filter(
      (relation) =>
        relation.kind === 'realization' &&
        relation.label !== '' &&
        inside.has(this.symbols.get(relation.target)?.module ?? ''),
    )

    return [
      ...new Map(
        ports.map((relation) => [
          portOf(relation),
          {
            symbol: portOf(relation),
            name: relation.label,
            kind: 'protocol' as const,
          },
        ]),
      ).values(),
    ]
  }

  isDriven(module: Module): boolean {
    const inside = new Set([
      module.id,
      ...this.within(module.id).map((each) => each.id),
    ])
    const moduleOf = (id: string) => this.symbols.get(id)?.module ?? id

    return this.relations.some(
      (relation) =>
        relation.kind === 'realization' &&
        inside.has(moduleOf(relation.source)) &&
        !inside.has(moduleOf(relation.target)),
    )
  }

  brokenAt(symbol: string, member = ''): Rule[] {
    return this.#broken.get(`${symbol}#${member}`) ?? []
  }

  isForbidden(source: string, target: string): boolean {
    return this.#forbidden.has(`${source}→${target}`)
  }

  forbidding(source: string, target: string): Rule[] {
    return (this.#forbidden.get(`${source}→${target}`) ?? []).flatMap(
      (id) => this.rules.find((rule) => rule.id === id) ?? [],
    )
  }

  isLibrary(id: string): boolean {
    return this.modules.get(id)?.kind === 'library'
  }

  isTest(id: string): boolean {
    return this.modules.get(id)?.kind === 'tests'
  }

  tested(): string[] {
    return this.dependencies
      .filter((dependency) => this.isTest(dependency.source))
      .flatMap((dependency) => [
        dependency.source,
        dependency.target,
        ...this.ancestorsOf(dependency.target),
      ])
  }

  isExpandable(module: Module): boolean {
    return (
      this.childrenOf(module.id).length > 0 ||
      this.symbolsOf(module.id).length > 0
    )
  }

  folders(): string[] {
    return this.programs
      .flatMap((program) => this.topOf(program))
      .flatMap((module) => [module, ...this.within(module.id)])
      .filter((module) => this.childrenOf(module.id).length > 0)
      .map((module) => module.id)
  }
}

interface LensRules {
  opens: (code: Code) => ReadonlySet<string>
  keepsProgram: (program: Program) => boolean
  keepsModule: (code: Code, module: Module) => boolean
  showsSymbol: (symbol: Symbol) => boolean
  focus: (code: Code) => ReadonlySet<string> | null
  hasNestedModules: boolean
  hasDependencies: boolean
  hasLiftedRelations: boolean
  hasQuietUnchanged: boolean
  isAboutTests: boolean
  hasFadedRoots: boolean
  hasRules: boolean
  hasBandsAtEveryDepth: boolean
}

function opening(
  code: Code,
  symbols: readonly Symbol[],
  modules: readonly Module[],
): Set<string> {
  return new Set([
    ...symbols.flatMap((symbol) => [
      symbol.module,
      ...code.ancestorsOf(symbol.module),
    ]),
    ...modules.flatMap((module) => code.ancestorsOf(module.id)),
  ])
}

function changedSymbols(code: Code): Symbol[] {
  return [...code.symbols.values()].filter(
    (symbol) =>
      symbol.change !== null ||
      [...symbol.fields, ...symbol.methods].some(
        (member) => member.change !== null,
      ),
  )
}

function changedModules(code: Code): Module[] {
  return [
    ...[...code.modules.values()].filter((module) => module.change !== null),
    ...code.programs
      .filter((program) => program.change !== null)
      .flatMap((program) => program.modules),
  ]
}

function changedDependencyEnds(code: Code): string[] {
  return code.dependencies
    .filter((dependency) => dependency.change !== null)
    .flatMap((dependency) => [dependency.source, dependency.target])
}

function modelSymbols(code: Code): Symbol[] {
  return [...code.symbols.values()].filter((symbol) =>
    MODEL_KINDS.has(symbol.kind),
  )
}

export function fadedRoots(code: Code, lens: Lens): ReadonlySet<string> {
  return LENSES[lens].hasFadedRoots ? code.compositionRoots : new Set()
}

export const LENSES: Readonly<Record<Lens, LensRules>> = {
  map: {
    opens: () => new Set(),
    keepsProgram: () => true,
    keepsModule: () => true,
    showsSymbol: (symbol) => symbol.is_public,
    focus: () => null,
    hasNestedModules: false,
    hasDependencies: true,
    hasLiftedRelations: true,
    hasQuietUnchanged: false,
    isAboutTests: false,
    hasFadedRoots: true,
    hasRules: true,
    hasBandsAtEveryDepth: false,
  },
  model: {
    opens: (code) => opening(code, modelSymbols(code), []),
    keepsProgram: (program) =>
      program.symbols.some((symbol) => MODEL_KINDS.has(symbol.kind)),
    keepsModule: (code, module) =>
      [module, ...code.within(module.id)].some((each) =>
        code.symbolsOf(each.id).some((symbol) => MODEL_KINDS.has(symbol.kind)),
      ),
    showsSymbol: (symbol) => MODEL_KINDS.has(symbol.kind),
    focus: (code) => LENSES.model.opens(code),
    hasNestedModules: true,
    hasDependencies: false,
    hasLiftedRelations: false,
    hasQuietUnchanged: false,
    isAboutTests: false,
    hasFadedRoots: false,
    hasRules: false,
    hasBandsAtEveryDepth: true,
  },
  changes: {
    opens: (code) =>
      new Set([
        ...opening(code, changedSymbols(code), changedModules(code)),
        ...changedDependencyEnds(code).flatMap((id) => code.ancestorsOf(id)),
      ]),
    keepsProgram: () => true,
    keepsModule: () => true,
    showsSymbol: (symbol) => symbol.is_public,
    focus: (code) =>
      new Set([
        ...LENSES.changes.opens(code),
        ...changedModules(code).map((module) => module.id),
      ]),
    hasNestedModules: false,
    hasDependencies: true,
    hasLiftedRelations: true,
    hasQuietUnchanged: true,
    isAboutTests: false,
    hasFadedRoots: false,
    hasRules: true,
    hasBandsAtEveryDepth: false,
  },
  tests: {
    opens: () => new Set(),
    keepsProgram: (program) =>
      program.modules.some((module) => module.kind === 'tests'),
    keepsModule: () => true,
    showsSymbol: (symbol) => symbol.is_public,
    focus: (code) => new Set(code.tested()),
    hasNestedModules: false,
    hasDependencies: true,
    hasLiftedRelations: true,
    hasQuietUnchanged: false,
    isAboutTests: true,
    hasFadedRoots: false,
    hasRules: false,
    hasBandsAtEveryDepth: false,
  },
}

export function sceneOf(code: Code, view: View): Scene {
  const lens = LENSES[view.lens]
  const quiet = quietOf(code, view)
  const kept = code.programs.filter((program) => lens.keepsProgram(program))
  const programs = kept.map((program) =>
    programNode(code, program, view, quiet),
  )
  const shown = new Set(programs.flatMap(idsWithin))
  const named = namedBy(code, view)
  const hidden = hiddenBreaks(code, shown)

  return {
    programs: programs.map((program) => ({
      ...program,
      children: program.children.map((child) => withBreaks(child, hidden)),
    })),
    arrows: [
      ...(lens.hasDependencies ? liftedArrows(code, shown, lens) : []),
      ...(lens.hasDependencies && !lens.isAboutTests
        ? requestArrows(code, shown, lens.hasQuietUnchanged)
        : []),
      ...(lens.isAboutTests
        ? []
        : relationArrows(code, shown, lens.hasLiftedRelations)),
    ].map((arrow) =>
      named === null ||
      (named.has(arrow.from) && named.has(arrow.to)) ||
      arrow.breaks.length > 0
        ? arrow
        : { ...arrow, isQuiet: true },
    ),
  }
}

function hiddenBreaks(
  code: Code,
  shown: ReadonlySet<string>,
): Map<string, number> {
  const holders = code.dependencies
    .filter(
      (dependency) =>
        dependency.breaks.length > 0 &&
        lifted(code, dependency.source, dependency.target, shown) === undefined,
    )
    .flatMap((dependency) => {
      const from = shownChain(code, dependency.source, shown)
      const to = new Set(shownChain(code, dependency.target, shown))

      return from.filter((each) => to.has(each)).slice(-1)
    })

  return new Map(
    [...Map.groupBy(holders, (id) => id)].map(([id, each]) => [
      id,
      each.length,
    ]),
  )
}

function withBreaks(node: Node, hidden: ReadonlyMap<string, number>): Node {
  return node.kind === 'module'
    ? {
        ...node,
        breaksInside: hidden.get(node.id) ?? 0,
        children: node.children.map((child) => withBreaks(child, hidden)),
      }
    : node
}

export function childrenOf(node: Node): Node[] {
  return node.kind === 'program' || node.kind === 'module' ? node.children : []
}

function idsWithin(node: Node): string[] {
  return [node.id, ...childrenOf(node).flatMap(idsWithin)]
}

function quietOf(code: Code, view: View): (id: string) => boolean {
  const named = namedBy(code, view)
  if (named !== null) return (id) => !named.has(id)
  const focus = LENSES[view.lens].focus(code)

  return (id) => focus !== null && !focus.has(id)
}

function namedBy(code: Code, view: View): ReadonlySet<string> | null {
  const selection = view.selection
  if (selection?.kind !== 'rule') return null
  const named =
    code.rules.find((rule) => rule.id === selection.id)?.modules ?? []

  return new Set([...named, ...named.flatMap((id) => code.ancestorsOf(id))])
}

function programNode(
  code: Code,
  program: Program,
  view: View,
  quiet: (id: string) => boolean,
): ProgramNode {
  const lens = LENSES[view.lens]
  const top = code
    .topOf(program)
    .filter((module) => lens.keepsModule(code, module))
    .toSorted((a, b) => Number(code.isDriven(a)) - Number(code.isDriven(b)))
  const bands = bandsOf(top)
  const hasRules = lens.hasRules
  const hovered = top.find((module) => module.id === view.hovered)

  return {
    kind: 'program',
    walls: hasRules || lens.hasBandsAtEveryDepth ? wallsOf(code, top) : [],
    id: program.id,
    program,
    bands,
    children: [
      ...top.map((module) => ({
        ...moduleNode(code, module, view, quiet),
        ...(hasRules ? ruledOf(code, module, top, hovered) : {}),
      })),
      ...program.modules
        .filter(
          (module) => module.kind === 'tests' && LENSES[view.lens].isAboutTests,
        )
        .map((module): TestsNode => ({
          kind: 'tests',
          id: module.id,
          module,
          partition: bands.length === 0 ? null : -1,
          isQuiet: false,
        })),
    ],
  }
}

function moduleNode(
  code: Code,
  module: Module,
  view: View,
  quiet: (id: string) => boolean,
): ModuleNode {
  const isExpanded = view.expanded.has(module.id)
  const isBanded = isExpanded && LENSES[view.lens].hasBandsAtEveryDepth
  const inside = code
    .childrenOf(module.id)
    .filter((child) => LENSES[view.lens].keepsModule(code, child))
  const offered = code.interfaceOf(module)
  const { cards, bands } = cardsAndBands(
    code,
    module,
    view,
    inside,
    view.selection?.kind === 'rule' && quiet(module.id),
  )

  return {
    kind: 'module',
    id: module.id,
    module,
    title: titleOf(module),
    isExpanded,
    isExpandable: code.isExpandable(module),
    rows: offered.flatMap((symbol) => operationRowsOf(code, symbol)),
    types: offered
      .filter((symbol) => TYPE_KINDS.has(symbol.kind))
      .map((symbol) => tagOf(symbol)),
    needs: [
      ...offered
        .filter((symbol) => symbol.kind === 'protocol')
        .map((symbol) => tagOf(symbol)),
      ...code.portsOf(module),
    ],
    operationCount: offered.reduce(
      (count, symbol) => count + operationsIn(symbol),
      0,
    ),
    implementationLines: code.implementationLines(module),
    breaksInside: 0,
    partition: module.level,
    isQuiet:
      quiet(module.id) ||
      (LENSES[view.lens].hasFadedRoots && code.compositionRoots.has(module.id)),
    libraries: code.librariesOf(module),
    guard: [],
    isSealed: false,
    refusal: null,
    bands,
    walls: isBanded ? wallsOf(code, inside) : [],
    children: isExpanded
      ? [
          ...inside.map((child) => moduleNode(code, child, view, quiet)),
          ...cards,
        ]
      : [],
  }
}

function titleOf(module: Module): string {
  const file = module.path.split('/').at(-1)

  return module.kind === 'file' && file !== undefined && file !== ''
    ? file
    : module.name
}

function bandsOf(modules: readonly Module[]): Band[] {
  const levels = [
    ...new Set(modules.flatMap((module) => module.level ?? [])),
  ].sort((a, b) => a - b)

  return levels.map((level) => ({
    level,
    title: modules
      .filter((module) => module.level === level)
      .map((module) => module.name)
      .sort()
      .join(' · '),
  }))
}

function wallsOf(code: Code, top: readonly Module[]): [string, string][] {
  return top.flatMap((a, index) =>
    top
      .slice(index + 1)
      .filter(
        (b) =>
          a.level !== null &&
          a.level === b.level &&
          code.isForbidden(a.id, b.id) &&
          code.isForbidden(b.id, a.id),
      )
      .map((b): [string, string] => [a.id, b.id]),
  )
}

function ruledOf(
  code: Code,
  module: Module,
  top: readonly Module[],
  hovered: Module | undefined,
): Pick<ModuleNode, 'guard' | 'isSealed' | 'refusal'> {
  const others = top.filter((each) => each.id !== module.id)
  const children = code.childrenOf(module.id)
  const guards = others
    .flatMap((other) => code.forbidding(other.id, module.id))
    .filter((rule) => rule.kind !== 'layers')
    .flatMap((rule) => rule.allowed)
    .filter((id) => id !== module.id)
  const guard = [...new Set(guards)].flatMap(
    (id) => code.modules.get(id)?.name ?? [],
  )

  return {
    guard: guard.length > 0 && guard.length <= 2 ? guard : [],
    isSealed:
      children.length > 0 &&
      others.every((other) =>
        children.every((child) => code.isForbidden(other.id, child.id)),
      ),
    refusal:
      hovered === undefined || hovered.id === module.id
        ? null
        : refusalOf(code, hovered, module),
  }
}

function refusalOf(code: Code, source: Module, target: Module): string | null {
  const rules = code.forbidding(source.id, target.id)
  const first = rules[0]
  if (first === undefined) return null
  if (
    rules.some((rule) => rule.kind === 'layers') &&
    source.level !== null &&
    target.level !== null
  ) {
    return target.level < source.level ? UP : SAME_BAND
  }
  const only = rules
    .flatMap((rule) => rule.allowed)
    .filter((id) => id !== target.id)
    .flatMap((id) => code.modules.get(id)?.name ?? [])
  if (only.length > 0 && only.length <= 2) return onlyOf(only)
  if (rules.some((rule) => rule.kind === 'independence')) return INDEPENDENT

  return ruleText(first.name)
}

function cardsOf(
  code: Code,
  module: Module,
  lens: LensRules,
  isQuiet: boolean,
): CardNode[] {
  const symbols = code
    .symbolsOf(module.id)
    .filter((symbol) => lens.showsSymbol(symbol))
  const cards = symbols
    .filter((symbol) => CARD_KINDS.has(symbol.kind))
    .map((symbol): CardNode => ({
      kind: 'card',
      id: symbol.id,
      title: symbol.name,
      symbol,
      rows: membersOf(code, symbol),
      partition: null,
      isQuiet,
      broken: code.brokenAt(symbol.id),
    }))
  const loose = symbols.filter((symbol) => !CARD_KINDS.has(symbol.kind))

  return loose.length === 0
    ? cards
    : [
        ...cards,
        {
          kind: 'card',
          id: `${module.id}${MEMBERS}`,
          title: module.name,
          symbol: null,
          rows: loose.map((symbol) => rowOf(code, symbol)),
          partition: null,
          isQuiet,
          broken: [],
        },
      ]
}

function cardsAndBands(
  code: Code,
  module: Module,
  view: View,
  inside: readonly Module[],
  isQuiet: boolean,
): { cards: CardNode[]; bands: Band[] } {
  if (!view.expanded.has(module.id)) return { cards: [], bands: [] }
  const lens = LENSES[view.lens]
  const cards = cardsOf(code, module, lens, isQuiet)
  if (inside.length > 0)
    return { cards, bands: lens.hasBandsAtEveryDepth ? bandsOf(inside) : [] }
  const tiers = tiersOf(cards)

  return {
    cards: cards.map((card) => ({
      ...card,
      partition: tiers.length > 0 ? tierOf(card.symbol) : null,
    })),
    bands: tiers,
  }
}

function tierOf(symbol: Symbol | null): number {
  if (symbol === null) return 0
  if (symbol.kind === 'protocol') return 2

  return TYPE_KINDS.has(symbol.kind) ? 1 : 0
}

function tiersOf(cards: readonly CardNode[]): Band[] {
  const present = [...new Set(cards.map((card) => tierOf(card.symbol)))].sort(
    (a, b) => a - b,
  )

  return present.length < 2
    ? []
    : present.map((level) => ({ level, title: TIERS[level] ?? '' }))
}

export function portOf(relation: Relation): string {
  return relation.label === ''
    ? relation.target
    : `${relation.target}#${relation.label}`
}

function tagOf(symbol: Symbol): Tag {
  return { symbol: symbol.id, name: symbol.name, kind: symbol.kind }
}

function publicMethods(symbol: Symbol): Symbol['methods'] {
  return symbol.methods.filter((method) => method.is_public)
}

function operationRowsOf(code: Code, symbol: Symbol): Row[] {
  if (symbol.kind === 'function') return [rowOf(code, symbol)]
  if (symbol.kind !== 'class') return []

  return [
    rowOf(code, symbol),
    ...publicMethods(symbol).map((method): Row => ({
      text: `.${method.name}(${method.parameters.map((parameter) => parameter.name).join(', ')})`,
      type: '',
      symbol: symbol.id,
      kind: 'method',
      isPublic: true,
      change: method.change,
      broken: code.brokenAt(symbol.id, method.name),
    })),
  ]
}

function operationsIn(symbol: Symbol): number {
  if (symbol.kind === 'function') return 1
  if (symbol.kind !== 'class') return 0

  return Math.max(1, publicMethods(symbol).length)
}

export function rowOf(code: Code, symbol: Symbol): Row {
  const text =
    symbol.kind === 'function'
      ? `${symbol.name}(${symbol.parameters.map((parameter) => parameter.name).join(', ')})`
      : symbol.name

  return {
    text,
    type: '',
    symbol: symbol.id,
    kind: symbol.kind,
    isPublic: symbol.is_public,
    change: symbol.change,
    broken: code.brokenAt(symbol.id),
  }
}

function membersOf(code: Code, symbol: Symbol): Row[] {
  if (symbol.kind === 'type' && symbol.fields.length === 0)
    return [memberRow(shortType(symbol.type), '', null, [])]
  const isEnumeration = symbol.kind === 'enumeration'

  return [
    ...symbol.fields
      .filter((field) => isEnumeration || field.is_public)
      .map((field) =>
        memberRow(
          `.${field.name}`,
          isEnumeration ? '' : shortType(field.type),
          field.change,
          code.brokenAt(symbol.id, field.name),
        ),
      ),
    ...symbol.methods
      .filter((method) => method.is_public)
      .map((method) =>
        memberRow(
          `.${method.name}(${method.parameters.map((parameter) => parameter.name).join(', ')})`,
          '',
          method.change,
          code.brokenAt(symbol.id, method.name),
        ),
      ),
  ]
}

function memberRow(
  text: string,
  type: string,
  change: Change | null,
  broken: Rule[],
): Row {
  return {
    text,
    type,
    symbol: null,
    kind: null,
    isPublic: true,
    change,
    broken,
  }
}

function shownChain(
  code: Code,
  id: string,
  shown: ReadonlySet<string>,
): string[] {
  return code.chainOf(id).filter((each) => shown.has(each))
}

function lifted(
  code: Code,
  source: string,
  target: string,
  shown: ReadonlySet<string>,
): readonly [string, string] | undefined {
  const from = shownChain(code, source, shown)
  const to = shownChain(code, target, shown)
  const split = from.findIndex((each, index) => to[index] !== each)
  const a = from[split]
  const b = to[split]

  return split === -1 || a === undefined || b === undefined ? undefined : [a, b]
}

function isDependency(link: Dependency | Relation): link is Dependency {
  return 'imports' in link
}

function liftedArrows(
  code: Code,
  shown: ReadonlySet<string>,
  { hasQuietUnchanged, isAboutTests, hasFadedRoots }: LensRules,
): Arrow[] {
  const links = [
    ...code.dependencies.filter(
      (dependency) =>
        code.isTest(dependency.source) === isAboutTests &&
        !code.isLibrary(dependency.target),
    ),
    ...(isAboutTests
      ? []
      : code.relations.filter((relation) => relation.kind === 'realization')),
  ]
  const grouped = Map.groupBy(
    links.flatMap((link) => {
      const ends = lifted(code, link.source, link.target, shown)

      return ends === undefined ? [] : [{ ends, link }]
    }),
    ({ ends }) => `${ends[0]}→${ends[1]}`,
  )

  return [...grouped].flatMap(([id, each]): Arrow[] => {
    const first = each[0]
    if (first === undefined) return []
    const linked = each.map(({ link }) => link)
    const dependencies = linked.filter(isDependency)
    const realizes = linked.flatMap((link) =>
      isDependency(link) ? [] : [link],
    )
    const change = combined(linked.map((link) => link.change))
    const isFromRoot = code.compositionRoots.has(first.ends[0])
    const breaks = [
      ...new Set(dependencies.flatMap((dependency) => dependency.breaks)),
    ].sort()

    return [
      {
        id,
        from: first.ends[0],
        to: first.ends[1],
        kind: realizes.length > 0 ? 'realization' : 'dependency',
        label: '',
        multiplicity: '',
        imports: dependencies.flatMap((dependency) => dependency.imports),
        realizes,
        symbols: isFromRoot
          ? []
          : realizes.length > 0
            ? realizes.map(portOf)
            : [
                ...new Set(
                  dependencies.flatMap((dependency) => dependency.symbols),
                ),
              ],
        breaks,
        change,
        isFromRoot: isFromRoot && hasFadedRoots && breaks.length === 0,
        isQuiet: hasQuietUnchanged && change === null,
      },
    ]
  })
}

function requestsBetween(programs: readonly Program[]): Request[] {
  const served = programs.flatMap((program) =>
    program.serves.map((endpoint) => ({ program: program.id, endpoint })),
  )

  return programs.flatMap((program) =>
    program.requests.flatMap((request) =>
      served
        .filter(
          ({ program: server, endpoint }) =>
            server !== program.id && routeOf(endpoint) === routeOf(request),
        )
        .map(({ endpoint }) => ({ source: request.module, served: endpoint })),
    ),
  )
}

function routeOf(endpoint: Endpoint): string {
  return `${endpoint.method} ${endpoint.path.replaceAll(/\{[^}]*\}/g, '{}')}`
}

function requestArrows(
  code: Code,
  shown: ReadonlySet<string>,
  isQuiet: boolean,
): Arrow[] {
  const grouped = Map.groupBy(
    code.requests.flatMap((request) => {
      const from = shownEnd(code, request.source, shown)
      const to = shownEnd(code, request.served.module, shown)

      return from === undefined || to === undefined
        ? []
        : [{ from, to, request }]
    }),
    ({ from, to }) => `${from}⇢${to}`,
  )

  return [...grouped].flatMap(([id, each]): Arrow[] => {
    const first = each[0]

    return first === undefined
      ? []
      : [
          {
            id,
            from: first.from,
            to: first.to,
            kind: 'request',
            label: '',
            multiplicity: '',
            imports: each.map(({ request }) => request.served.source),
            realizes: [],
            symbols: [],
            isFromRoot: false,
            breaks: [],
            change: null,
            isQuiet,
          },
        ]
  })
}

function shownEnd(
  code: Code,
  module: string,
  shown: ReadonlySet<string>,
): string | undefined {
  const own = `${module}${MEMBERS}`

  return shown.has(own) ? own : shownChain(code, module, shown).at(-1)
}

function combined(changes: readonly (Change | null)[]): Change | null {
  const kinds = new Set(changes)
  if (kinds.size === 1) return changes[0] ?? null

  return kinds.has('added') || kinds.has('removed') || kinds.has('changed')
    ? 'changed'
    : null
}

function relationArrows(
  code: Code,
  shown: ReadonlySet<string>,
  hasLiftedRelations: boolean,
): Arrow[] {
  return code.relations
    .filter(
      (relation) => shown.has(relation.source) && shown.has(relation.target),
    )
    .filter(
      (relation) =>
        !hasLiftedRelations ||
        (relation.kind !== 'realization' &&
          lifted(code, relation.source, relation.target, shown)?.join() ===
            [relation.source, relation.target].join()),
    )
    .map((relation) => ({
      id: `${relation.source}→${relation.target}:${relation.kind}:${relation.label}`,
      from: relation.source,
      to: relation.target,
      kind: relation.kind,
      label: relation.label,
      multiplicity: relation.multiplicity,
      imports: [],
      realizes: [],
      symbols: [],
      isFromRoot: false,
      breaks: [],
      change: relation.change,
      isQuiet: false,
    }))
}
