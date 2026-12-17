export type ModuleKind = 'package' | 'file' | 'library'
export type Change = 'added' | 'removed' | 'changed'
export type SymbolKind =
  | 'class'
  | 'protocol'
  | 'model'
  | 'enumeration'
  | 'function'
  | 'type'
  | 'constant'
export type RelationKind =
  'inheritance' | 'realization' | 'composition' | 'association'

export interface Structure {
  programs: Program[]
  base: string | null
  since: string | null
}
export interface Program {
  id: string
  name: string
  path: string
  rules_file: string
  modules: Module[]
  symbols: Symbol[]
  dependencies: Dependency[]
  relations: Relation[]
  rules: Rule[]
  forbidden: Forbidden[]
  serves: Endpoint[]
  requests: Endpoint[]
  change: Change | null
}
export interface Module {
  id: string
  name: string
  parent: string | null
  kind: ModuleKind
  path: string
  file: string
  level: number | null
  interface: string[]
  change: Change | null
}
export interface Symbol {
  id: string
  module: string
  name: string
  kind: SymbolKind
  is_public: boolean
  parameters: Parameter[]
  returns: string
  type: string
  fields: Member[]
  methods: Method[]
  bases: string[]
  source: Source
  change: Change | null
}
export interface Parameter {
  name: string
  type: string
  default: string
}
export interface Member {
  name: string
  type: string
  is_public: boolean
  change: Change | null
}
export interface Method {
  name: string
  parameters: Parameter[]
  returns: string
  is_public: boolean
  change: Change | null
}
export interface Source {
  path: string
  line: number
  text: string
}
export interface Dependency {
  source: string
  target: string
  imports: Source[]
  symbols: string[]
  breaks: string[]
  change: Change | null
}
export interface Relation {
  source: string
  target: string
  kind: RelationKind
  label: string
  multiplicity: string
  wiring: Source[]
  change: Change | null
}
export interface Rule {
  id: string
  name: string
  kind: string
  definition: string
  modules: string[]
  allowed: string[]
  is_kept: boolean
  violations: Source[][]
  breaking: Breaking[]
  change: Change | null
}
export interface Breaking {
  symbol: string
  member: string
}
export interface Forbidden {
  source: string
  target: string
  rules: string[]
}
export interface Endpoint {
  method: string
  path: string
  module: string
  source: Source
}
