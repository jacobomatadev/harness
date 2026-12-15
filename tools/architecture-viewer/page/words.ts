import type {
  Change,
  Module,
  Relation,
  Rule,
  Symbol,
} from '../structure/document.ts'
import type { Lens } from './view.ts'

export const LENS_TITLES: Readonly<Record<Lens, string>> = {
  map: 'Modules',
  model: 'Data model',
  changes: 'Changes',
  tests: 'Tests',
}

export const BADGES: Readonly<Record<Symbol['kind'], string>> = {
  model: 'M',
  enumeration: 'E',
  protocol: 'P',
  class: 'C',
  type: 'T',
  function: 'ƒ',
  constant: 'K',
}

export const KINDS: Readonly<Record<Symbol['kind'], string>> = {
  model: 'model',
  enumeration: 'enumeration',
  protocol: 'protocol',
  class: 'class',
  type: 'type',
  function: 'function',
  constant: 'constant',
}

export const MODULE_KINDS: Readonly<Record<Module['kind'], string>> = {
  package: 'package',
  file: 'file',
  library: 'library',
  tests: 'tests',
}

export const CHANGES: Readonly<Record<Change, string>> = {
  added: 'added',
  removed: 'removed',
  changed: 'changed',
}

export const RELATIONS: Readonly<
  Record<Relation['kind'], readonly [string, string]>
> = {
  composition: ['contains', 'contained by'],
  association: ['uses the value of', 'used as a value by'],
  inheritance: ['inherits from', 'inherited by'],
  realization: ['implements', 'implemented by'],
}

export const UP = '↑ up'
export const SAME_BAND = '| same band'
export const INDEPENDENT = '| independent'

export function onlyOf(names: readonly string[]): string {
  return `only ${names.join(', ')}`
}

export function ruleText(name: string): string {
  const text = name.replaceAll('-', ' ')

  return text.length > 30 ? `${text.slice(0, 29)}…` : text
}

export function rulesOf(rules: readonly Pick<Rule, 'is_kept'>[]): string {
  const broken = rules.filter((rule) => !rule.is_kept).length
  if (broken > 0)
    return broken === 1 ? '1 rule broken' : `${String(broken)} rules broken`

  return `✓ ${String(rules.length)} rules kept`
}

export function portOf(label: string, owner: string): string {
  return label === '' ? owner : `${label} of ${owner}`
}

export function linesOf(count: number): string {
  return count === 1 ? '1 line' : `${String(count)} lines`
}

export function brokenInside(count: number): string {
  if (count === 0) return ''

  return count === 1
    ? '1 rule broken inside'
    : `${String(count)} rules broken inside`
}

export const TIERS: readonly string[] = ['', 'types', 'needs']

const CHOICES = 3

export function shortType(text: string): string {
  const bare = unannotated(text).replaceAll(/\b[a-z_][a-z0-9_]*\./g, '')
  const choices = topLevel(bare, '|')

  return choices.length > CHOICES
    ? `${choices.slice(0, CHOICES).join(' | ')} … +${String(choices.length - CHOICES)}`
    : bare
}

function unannotated(text: string): string {
  const inside = /^Annotated\[(.*)\]$/s.exec(text.trim())?.[1]

  return inside === undefined ? text : (topLevel(inside, ',')[0] ?? text)
}

function topLevel(text: string, separator: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let index = 0; index < text.length; index += 1) {
    const character = text.charAt(index)
    if (character === '[' || character === '(') depth += 1
    if (character === ']' || character === ')') depth -= 1
    if (character === separator && depth === 0) {
      parts.push(text.slice(start, index).trim())
      start = index + 1
    }
  }

  return [...parts, text.slice(start).trim()]
}
