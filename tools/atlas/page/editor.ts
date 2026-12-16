import { html, nothing, type TemplateResult } from 'lit-html'
import type { Source } from '../structure/document.ts'
import type { Arrow, Code } from './scene.ts'
import type { Selection } from './view.ts'

export interface Opening {
  path: string
  lines: readonly number[]
  symbol: string
  find: string
}

export interface Token {
  content: string
  color: string
  isItalic: boolean
}

export type File =
  | { state: 'reading' }
  | { state: 'read'; lines: readonly (readonly Token[])[] }
  | { state: 'failed'; reason: string }

export interface Tabs {
  activate: (index: number) => void
  close: () => void
}

const ICONS: Readonly<Record<string, readonly [string, string]>> = {
  py: ['py', '#519aba'],
  ts: ['TS', '#519aba'],
  mts: ['TS', '#519aba'],
  cts: ['TS', '#519aba'],
  tsx: ['⚛', '#519aba'],
  jsx: ['⚛', '#cbcb41'],
  js: ['JS', '#cbcb41'],
  mjs: ['JS', '#cbcb41'],
  cjs: ['JS', '#cbcb41'],
  json: ['{}', '#cbcb41'],
  toml: ['⚙', '#6d8086'],
  cfg: ['⚙', '#6d8086'],
}

export function openingsOf(
  code: Code,
  selection: Selection,
  arrows: readonly Arrow[],
): Opening[] {
  switch (selection.kind) {
    case 'module':
      return moduleOpenings(code, selection.id)
    case 'symbol':
      return symbolOpenings(code, selection.id)
    case 'arrow':
      return arrowOpenings(code, selection.id, arrows)
    case 'rule':
      return ruleOpenings(code, selection.id)
  }
}

function moduleOpenings(code: Code, id: string): Opening[] {
  const module = code.modules.get(id)

  return module === undefined || module.file === ''
    ? []
    : [{ path: module.file, lines: [], symbol: '', find: '' }]
}

function symbolOpenings(code: Code, id: string): Opening[] {
  const symbol = code.symbols.get(id)

  return symbol === undefined || symbol.source.path === ''
    ? []
    : [
        {
          path: symbol.source.path,
          lines: linesOf(symbol.source),
          symbol: symbol.name,
          find: '',
        },
      ]
}

function arrowOpenings(
  code: Code,
  id: string,
  arrows: readonly Arrow[],
): Opening[] {
  const arrow = arrows.find((each) => each.id === id)
  if (arrow === undefined) return []
  const sources = [
    ...arrow.imports,
    ...arrow.realizes.flatMap((relation) => relation.wiring),
  ]
  if (sources.length > 0) return byFile(sources)

  return code.symbols.has(arrow.from)
    ? symbolOpenings(code, arrow.from)
    : moduleOpenings(code, arrow.from)
}

function ruleOpenings(code: Code, id: string): Opening[] {
  const program = code.programs.find((each) =>
    each.rules.some((rule) => rule.id === id),
  )
  const rule = program?.rules.find((each) => each.id === id)
  if (program === undefined || rule === undefined) return []

  return [
    { path: program.rules_file, lines: [], symbol: rule.name, find: rule.name },
    ...byFile(rule.violations.flat()),
  ]
}

function byFile(sources: readonly Source[]): Opening[] {
  return [...Map.groupBy(sources, (source) => source.path)].map(
    ([path, each]) => ({
      path,
      lines: [...new Set(each.flatMap(linesOf))],
      symbol: '',
      find: '',
    }),
  )
}

function linesOf(source: Source): number[] {
  return Array.from(
    { length: source.text.split('\n').length },
    (_, index) => source.line + index,
  )
}

export function languageOf(path: string): string {
  return /\.([^./]+)$/.exec(path)?.[1] ?? ''
}

export function markedIn(file: File, opening: Opening): ReadonlySet<number> {
  if (opening.lines.length > 0 || opening.find === '' || file.state !== 'read')
    return new Set(opening.lines)
  const index = file.lines.findIndex((tokens) =>
    tokens
      .map((token) => token.content)
      .join('')
      .includes(opening.find),
  )

  return new Set(index === -1 ? [] : [index + 1])
}

export function editor(
  openings: readonly Opening[],
  active: number,
  fileOf: (path: string) => File,
  tabs: Tabs,
): TemplateResult {
  const shown = active < openings.length ? active : 0
  const opening = openings[shown]
  if (opening === undefined) return html``
  const file = fileOf(opening.path)

  return html`<section class="editor" aria-label=${opening.path}>
    <div class="tabs" role="tablist">
      ${openings.map((each, index) => tab(each, index === shown, index, tabs))}
    </div>
    <nav class="breadcrumbs" aria-label="Breadcrumbs">
      ${opening.path
        .split('/')
        .map((part) => html`<span class="crumb">${part}</span>`)}
      ${
        opening.symbol === ''
          ? nothing
          : html`<span class="crumb symbol">${opening.symbol}</span>`
      }
    </nav>
    ${body(file, markedIn(file, opening))}
  </section>`
}

function tab(
  opening: Opening,
  isActive: boolean,
  index: number,
  tabs: Tabs,
): TemplateResult {
  const [glyph, color] = ICONS[languageOf(opening.path)] ?? ['≡', '#8c8c8c']

  return html`<div
    class=${`tab ${isActive ? 'active' : ''}`}
    role="tab"
    aria-selected=${isActive}
    title=${opening.path}
    @click=${() => {
      tabs.activate(index)
    }}
  >
    <span class="file-icon" style=${`color: ${color}`}>${glyph}</span>
    <span class="tab-name">${opening.path.split('/').at(-1)}</span>
    <button
      class="tab-close"
      title="Close (Esc)"
      @click=${(event: Event) => {
        event.stopPropagation()
        tabs.close()
      }}
    >
      ×
    </button>
  </div>`
}

function body(file: File, marked: ReadonlySet<number>): TemplateResult {
  switch (file.state) {
    case 'reading':
      return html`<div class="code"><p class="note">Reading…</p></div>`
    case 'failed':
      return html`<div class="code">
        <p class="note">Could not read it: ${file.reason}</p>
      </div>`
    case 'read':
      return html`<div class="code" tabindex="0">
        ${file.lines.map((tokens, index) => line(tokens, index + 1, marked))}
      </div>`
  }
}

function line(
  tokens: readonly Token[],
  number: number,
  marked: ReadonlySet<number>,
): TemplateResult {
  return html`<div class=${`code-line ${marked.has(number) ? 'marked' : ''}`}>
    <span class="line-number">${number}</span
    ><span class="line-text"
      >${tokens.map(
        (token) =>
          html`<span
            style=${`color: ${token.color}${token.isItalic ? '; font-style: italic' : ''}`}
            >${token.content}</span
          >`,
      )}</span
    >
  </div>`
}
