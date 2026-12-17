import { html, nothing, type TemplateResult } from 'lit-html'
import type { Change, Rule } from '../structure/document.ts'
import type { Code } from './scene.ts'
import type { Action } from './view.ts'
import { BADGES, CHANGES, KINDS } from './words.ts'

type Send = (action: Action) => void

export function legend(): TemplateResult {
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
        <li><span class="swatch broken"></span>breaks a rule of the CI</li>
        <li><span class="swatch band"></span>level of the layers contract</li>
        <li>
          <span class="swatch dot added"></span>added ·
          <span class="swatch dot changed"></span>changed against the base
        </li>
      </ul>
      <p class="hint">
        Click a module to open it down to its files, and its header to close it;
        double-click anything to read its code, which then follows each click.
      </p>
    </section>
  `
}

export function rules(code: Code, send: Send): TemplateResult {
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
          send({ type: 'read', selection: { kind: 'rule', id: rule.id } })
        }}
      >
        <span class="status"></span>
        <span class="rule-name">${rule.name}</span>
        ${changeChip(rule.change)}
      </button>
    </li>
  `
}

function changeChip(change: Change | null): TemplateResult | typeof nothing {
  return change === null
    ? nothing
    : html`<span class=${`chip ${change}`}>${CHANGES[change]}</span>`
}
