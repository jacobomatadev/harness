import { html, nothing, type TemplateResult } from 'lit-html'
import type {
  Change,
  Member,
  Method,
  Module,
  Parameter,
  Relation,
  Rule,
  Source,
  Symbol,
} from '../structure/document.ts'
import type { Arrow, Code } from './scene.ts'
import type { Action, View } from './view.ts'
import {
  BADGES,
  CHANGES,
  KINDS,
  linesOf,
  MODULE_KINDS,
  portOf,
  RELATIONS,
} from './words.ts'

type Send = (action: Action) => void

export function inspector(
  code: Code,
  view: View,
  arrows: readonly Arrow[],
  send: Send,
): TemplateResult {
  const selection = view.selection
  if (selection === null) return asideOf(code, view, send)
  switch (selection.kind) {
    case 'module': {
      const module = code.modules.get(selection.id)
      return module === undefined
        ? asideOf(code, view, send)
        : moduleCard(code, module, view, send)
    }
    case 'symbol': {
      const symbol = code.symbols.get(selection.id)
      return symbol === undefined
        ? asideOf(code, view, send)
        : symbolCard(code, symbol, send)
    }
    case 'arrow': {
      const arrow = arrows.find((each) => each.id === selection.id)
      return arrow === undefined
        ? asideOf(code, view, send)
        : arrowCard(code, arrow, send)
    }
    case 'rule': {
      const rule = code.rules.find((each) => each.id === selection.id)
      return rule === undefined
        ? asideOf(code, view, send)
        : ruleCard(code, rule, send)
    }
  }
}

export function asideOf(code: Code, view: View, send: Send): TemplateResult {
  switch (view.aside) {
    case 'legend':
      return legend()
    case 'rules':
      return rules(code, send)
    case null:
      return html``
  }
}

function legend(): TemplateResult {
  return html`
    <section class="card">
      <h2>How to read it</h2>
      <ul class="legend">
        <li>
          <span class="swatch line"></span>depends on: the upper module uses the
          lower one; one line per pair, split into a mark on each row it uses,
          from the left
        </li>
        <li>
          <span class="swatch request"></span>requests a route: from the module
          that asks to the one of another program that serves it
        </li>
        <li>
          <span class="swatch realization"></span>implements a port: lands from
          the right on it, and the module that declares it calls it
        </li>
        <li>
          <span class="swatch implementation"></span>implementation: taller the
          more lines behind the interface
        </li>
        <li class="kinds">
          ${(
            [
              'protocol',
              'model',
              'enumeration',
              'class',
              'function',
              'type',
            ] as const
          ).map(
            (kind) =>
              html`<span class="kind"
                ><span class=${`badge kind-${kind}`}>${BADGES[kind]}</span
                >${kind === 'protocol' ? 'port' : KINDS[kind]}</span
              >`,
          )}
        </li>
        <li>
          <span class="swatch library"></span>a library it uses, locked when a
          rule keeps it there
        </li>
        <li>
          <span class="swatch faded"></span>entry and composition root: faded,
          their arrows on hover
        </li>
        <li>
          <span class="swatch tests"></span>tests, in their lens: one more
          caller, landing on what they use
        </li>
        <li><span class="swatch broken"></span>breaks a rule of the CI</li>
        <li><span class="swatch band"></span>level of the layers contract</li>
        <li>
          <span class="swatch dot added"></span>added ·
          <span class="swatch dot changed"></span>changed against the base
        </li>
      </ul>
      <p class="hint">
        Click for the detail; double-click or the chevron to open a module.
      </p>
    </section>
  `
}

function rules(code: Code, send: Send): TemplateResult {
  return html`
    ${code.programs.map(
      (program) => html`
        <section class="card">
          <h2>${program.name} rules ${changeChip(program.change)}</h2>
          <ul class="rules">
            ${[...program.rules]
              .sort((a, b) => Number(a.is_kept) - Number(b.is_kept))
              .map((rule) => ruleRow(rule, send))}
          </ul>
        </section>
      `,
    )}
  `
}

function ruleRow(rule: Rule, send: Send): TemplateResult {
  return html`
    <li>
      <button
        class=${`rule ${rule.is_kept ? 'kept' : 'broken'}`}
        @click=${() => {
          send({ type: 'select', selection: { kind: 'rule', id: rule.id } })
        }}
      >
        <span class="status"></span>
        <span class="rule-name">${rule.name}</span>
        ${changeChip(rule.change)}
      </button>
    </li>
  `
}

function header(
  title: string,
  kind: string,
  change: Change | null,
  where: string,
): TemplateResult {
  return html`
    <header class="detail-head">
      <p class="kind">${kind}</p>
      <h1>${title} ${changeChip(change)}</h1>
      ${where === '' ? nothing : html`<p class="where">${where}</p>`}
    </header>
  `
}

function changeChip(change: Change | null): TemplateResult | typeof nothing {
  return change === null
    ? nothing
    : html`<span class=${`chip ${change}`}>${CHANGES[change]}</span>`
}

function moduleCard(
  code: Code,
  module: Module,
  view: View,
  send: Send,
): TemplateResult {
  const offered = code.interfaceOf(module)
  const hidden = code.hiddenIn(module)
  const ids = new Set(
    [module, ...code.within(module.id)].map((each) => each.id),
  )
  const uses = grouped(
    code.dependencies.filter(
      (each) => ids.has(each.source) && !ids.has(each.target),
    ),
    (each) => each.target,
  )
  const used = grouped(
    code.dependencies.filter(
      (each) => ids.has(each.target) && !ids.has(each.source),
    ),
    (each) => each.source,
  )
  const named = code.rules.filter((rule) =>
    rule.modules.some((id) => ids.has(id)),
  )

  return html`
    ${header(module.name, MODULE_KINDS[module.kind], module.change, module.path === '' ? '' : module.path)}
    ${
      code.isExpandable(module)
        ? html`<button
            class="action"
            @click=${() => {
              send({ type: 'toggle', id: module.id })
            }}
          >
            ${view.expanded.has(module.id) ? 'Close in the map' : 'Open in the map'}
          </button>`
        : nothing
    }
    ${
      module.kind === 'tests'
        ? nothing
        : html`
            ${section(
              `Interface · ${String(offered.length)}`,
              offered.map((symbol) => symbolRow(symbol, send)),
              'Empty: callers go into its parts.',
            )}
            ${section(
              `Implementation · ${linesOf(code.implementationLines(module))}`,
              hidden.map((symbol) => symbolRow(symbol, send)),
              'It keeps nothing beyond what its interface offers.',
            )}
          `
    }
    ${section(
      'Depends on',
      uses.map(([target, each]) =>
        moduleLink(
          code,
          target,
          each.length,
          each.some((one) => one.breaks.length > 0),
          send,
        ),
      ),
      'Nothing in the code.',
    )}
    ${section(
      'Depended on by',
      used.map(([source, each]) =>
        moduleLink(
          code,
          source,
          each.length,
          each.some((one) => one.breaks.length > 0),
          send,
        ),
      ),
      'Nothing.',
    )}
    ${
      named.length === 0
        ? nothing
        : section(
            'Rules that name it',
            named.map((rule) => ruleRow(rule, send)),
            '',
          )
    }
  `
}

function grouped<T>(
  items: readonly T[],
  key: (item: T) => string,
): [string, T[]][] {
  return [...Map.groupBy(items, key)].sort(([a], [b]) => a.localeCompare(b))
}

function section(
  title: string,
  items: readonly TemplateResult[],
  empty: string,
): TemplateResult {
  return html`
    <section class="card">
      <h2>${title}</h2>
      ${
        items.length === 0
          ? html`<p class="empty">${empty}</p>`
          : html`<ul class="list">
              ${items}
            </ul>`
      }
    </section>
  `
}

function symbolRow(symbol: Symbol, send: Send): TemplateResult {
  return html`
    <li>
      <button
        class="link"
        @click=${() => {
          send({ type: 'select', selection: { kind: 'symbol', id: symbol.id } })
        }}
      >
        <span class=${`badge kind-${symbol.kind}`}>${BADGES[symbol.kind]}</span>
        <code>${signatureOf(symbol)}</code>
        ${changeChip(symbol.change)}
      </button>
    </li>
  `
}

function moduleLink(
  code: Code,
  id: string,
  imports: number | null,
  isBroken: boolean,
  send: Send,
): TemplateResult {
  const module = code.modules.get(id)

  return html`
    <li>
      <button
        class=${`link ${isBroken ? 'broken' : ''}`}
        @click=${() => {
          send({ type: 'select', selection: { kind: 'module', id } })
        }}
      >
        <span class="module-name">${nameOf(code, id)}</span>
        <span class="count"
          >${module?.kind === 'library' ? 'library' : imports === null ? '' : imports === 1 ? '1 import' : `${String(imports)} imports`}</span
        >
      </button>
    </li>
  `
}

function nameOf(code: Code, id: string): string {
  const module = code.modules.get(id)
  if (module === undefined) return code.symbols.get(id)?.name ?? id
  const chain = [...code.ancestorsOf(id)].reverse().slice(1)

  return [
    ...chain.map((each) => code.modules.get(each)?.name ?? each),
    module.name,
  ].join('.')
}

function signatureOf(symbol: Symbol): string {
  switch (symbol.kind) {
    case 'function':
      return `${symbol.name}(${parametersOf(symbol.parameters)})${returnsOf(symbol.returns)}`
    case 'constant':
    case 'type':
      return symbol.type === '' ? symbol.name : `${symbol.name}: ${symbol.type}`
    case 'class':
    case 'enumeration':
    case 'model':
    case 'protocol':
      return symbol.name
  }
}

function parametersOf(parameters: readonly Parameter[]): string {
  return parameters
    .map((parameter) =>
      parameter.type === ''
        ? parameter.name
        : `${parameter.name}: ${parameter.type}`,
    )
    .join(', ')
}

function returnsOf(returns: string): string {
  return returns === '' ? '' : ` → ${returns}`
}

function symbolCard(code: Code, symbol: Symbol, send: Send): TemplateResult {
  return html`
    ${header(symbol.name, `${symbol.is_public ? '' : 'private '}${KINDS[symbol.kind]}`, symbol.change, `${symbol.source.path}:${String(symbol.source.line)}`)}
    ${goToModule(code, symbol, send)} ${shapeOf(symbol)}
    ${relationsOf(code, symbol, send)}
    ${symbol.kind === 'type' && symbol.fields.length === 0 ? section('Definition', [html`<li><code>${symbol.type}</code></li>`], '') : nothing}
    <section class="card">
      <h2>Code</h2>
      ${excerpt(symbol.source.text, symbol.source.line)}
    </section>
  `
}

function goToModule(
  code: Code,
  symbol: Symbol,
  send: Send,
): TemplateResult | typeof nothing {
  const module = code.modules.get(symbol.module)
  if (module === undefined) return nothing

  return html`<button
    class="action"
    @click=${() => {
      send({ type: 'select', selection: { kind: 'module', id: module.id } })
    }}
  >
    Go to ${nameOf(code, module.id)}
  </button>`
}

function shapeOf(symbol: Symbol): TemplateResult {
  return html`
    ${symbol.kind === 'function' || symbol.parameters.length > 0 ? parametersTable(symbol) : nothing}
    ${symbol.fields.length > 0 ? membersTable(symbol.kind === 'enumeration' ? 'Values' : 'Fields', symbol.fields) : nothing}
    ${symbol.methods.length > 0 ? methodsList(symbol.methods) : nothing}
    ${
      symbol.bases.length > 0
        ? section(
            'Inherits from',
            symbol.bases.map((base) => html`<li><code>${base}</code></li>`),
            '',
          )
        : nothing
    }
  `
}

function relationsOf(
  code: Code,
  symbol: Symbol,
  send: Send,
): TemplateResult | typeof nothing {
  const out = code.relations.filter((relation) => relation.source === symbol.id)
  const back = code.relations.filter(
    (relation) => relation.target === symbol.id,
  )
  if (out.length + back.length === 0) return nothing

  return section(
    'Relations',
    [
      ...out.map((relation) =>
        relationRow(code, relation, relation.target, 0, send),
      ),
      ...back.map((relation) =>
        relationRow(code, relation, relation.source, 1, send),
      ),
    ],
    '',
  )
}

function parametersTable(symbol: Symbol): TemplateResult {
  return html`
    <section class="card">
      <h2>${symbol.kind === 'function' ? 'Parameters' : 'Constructor'}</h2>
      ${
        symbol.parameters.length === 0
          ? html`<p class="empty">None.</p>`
          : html`<table class="table">
              <tbody>
                ${symbol.parameters.map(
                  (parameter) =>
                    html`<tr>
                      <th><code>${parameter.name}</code></th>
                      <td>
                        <code
                          >${parameter.type === '' ? '—' : parameter.type}</code
                        >${parameter.default === '' ? nothing : html`<span class="default"> = ${parameter.default}</span>`}
                      </td>
                    </tr>`,
                )}
              </tbody>
            </table>`
      }
      ${symbol.kind === 'function' ? html`<p class="returns">Returns <code>${symbol.returns === '' ? 'nothing declared' : symbol.returns}</code></p>` : nothing}
    </section>
  `
}

function membersTable(
  title: string,
  members: readonly Member[],
): TemplateResult {
  return html`
    <section class="card">
      <h2>${title} · ${members.length}</h2>
      <table class="table">
        <tbody>
          ${members.map(
            (member) =>
              html`<tr
                class=${`${member.is_public ? '' : 'private'} ${member.change === null ? '' : `is-${member.change}`}`}
              >
                <th><code>${member.name}</code></th>
                <td>
                  ${member.type === '' ? nothing : html`<code>${member.type}</code>`}
                  ${changeChip(member.change)}
                </td>
              </tr>`,
          )}
        </tbody>
      </table>
    </section>
  `
}

function methodsList(methods: readonly Method[]): TemplateResult {
  return section(
    `Methods · ${String(methods.length)}`,
    methods.map(
      (method) =>
        html`<li class=${method.is_public ? '' : 'private'}>
          <code
            >${method.name}(${parametersOf(method.parameters)})${returnsOf(method.returns)}</code
          >
          ${changeChip(method.change)}
        </li>`,
    ),
    '',
  )
}

function relationRow(
  code: Code,
  relation: Relation,
  other: string,
  side: 0 | 1,
  send: Send,
): TemplateResult {
  const symbol = code.symbols.get(other)
  const ends = [relation.label, relation.multiplicity].filter(Boolean).join(' ')

  return html`
    <li>
      <button
        class="link"
        @click=${() => {
          send({ type: 'select', selection: { kind: 'symbol', id: other } })
        }}
      >
        <span class="how">${RELATIONS[relation.kind][side]}</span>
        <code>${symbol?.name ?? other}</code>
        ${ends === '' ? nothing : html`<span class="count">${ends}</span>`}
      </button>
    </li>
  `
}

function excerpt(text: string, first: number): TemplateResult {
  return html`<div class="source">
    ${text.split('\n').map(
      (line, index) =>
        html`<div class="line">
          <span class="number">${first + index}</span>
          <span class="text" .textContent=${line}></span>
        </div>`,
    )}
  </div>`
}

function arrowCard(code: Code, arrow: Arrow, send: Send): TemplateResult {
  const broken = code.rules.filter((rule) => arrow.breaks.includes(rule.id))

  return html`
    ${header(`${nameOf(code, arrow.from)} → ${nameOf(code, arrow.to)}`, arrow.kind === 'dependency' || arrow.kind === 'request' ? arrow.kind : RELATIONS[arrow.kind][0], arrow.change, '')}
    ${
      broken.length === 0
        ? nothing
        : section(
            'Breaks',
            broken.map((rule) => ruleRow(rule, send)),
            '',
          )
    }
    ${
      arrow.realizes.length === 0
        ? nothing
        : section(
            'Implements',
            arrow.realizes.map((relation) => realizationRow(code, relation)),
            '',
          )
    }
    ${section(
      `${arrow.kind === 'request' ? 'Routes it requests' : 'Imports'} · ${String(arrow.imports.length)}`,
      arrow.imports.map((each) => html`<li>${importRow(each)}</li>`),
      arrow.realizes.some((relation) => relation.wiring.length > 0)
        ? 'None: it fits by its types and is plugged in where it is built.'
        : 'A relation between classes, not an import.',
    )}
  `
}

function realizationRow(code: Code, relation: Relation): TemplateResult {
  return html`<li>
    <p class="realization">
      <code>${nameOf(code, relation.source)}</code>
      ${RELATIONS.realization[0]}
      <code>${portOf(relation.label, nameOf(code, relation.target))}</code>
    </p>
    ${relation.wiring.map((each) => importRow(each))}
  </li>`
}

function importRow(source: Source): TemplateResult {
  return html`<div class="import">
    <span class="where">${source.path}:${source.line}</span>
    <code>${source.text}</code>
  </div>`
}

function ruleCard(code: Code, rule: Rule, send: Send): TemplateResult {
  return html`
    ${header(rule.name, `rule · ${rule.kind}`, rule.change, '')}
    <p class=${`verdict ${rule.is_kept ? 'kept' : 'broken'}`}>
      ${rule.is_kept ? 'Kept' : 'Broken'}
    </p>
    <section class="card">
      <h2>Definition</h2>
      <pre class="definition">${rule.definition}</pre>
    </section>
    ${section(
      `Names · ${String(rule.modules.length)}`,
      rule.modules.map((id) => moduleLink(code, id, null, false, send)),
      'No module today.',
    )}
    ${
      rule.violations.length === 0
        ? nothing
        : section(
            `Broken by · ${String(rule.violations.length)}`,
            rule.violations.map(
              (chain) =>
                html`<li class=${chain.length > 1 ? 'chain' : ''}>
                  ${
                    chain.length > 1
                      ? html`<p class="hint">
                          Indirect: no single import breaks it by itself.
                        </p>`
                      : nothing
                  }
                  ${chain.map((each) => importRow(each))}
                </li>`,
            ),
            '',
          )
    }
  `
}
