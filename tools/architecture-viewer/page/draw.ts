import { html, nothing, svg, type SVGTemplateResult } from 'lit-html'
import { repeat } from 'lit-html/directives/repeat.js'
import type { Change, Rule, Source, Symbol } from '../structure/document.ts'
import {
  chipsHeight,
  implementationHeight,
  tagsHeight,
  rowsHeight,
  SIZE,
  withBreaks,
  type Box,
  type BandBox,
  type Line,
  type Marks,
  type Placed,
} from './layout.ts'
import {
  childrenOf,
  type Arrow,
  type CardNode,
  type ModuleNode,
  type Node,
  type TestsNode,
  type Row,
} from './scene.ts'
import { isSelected, type Action, type View } from './view.ts'
import { BADGES, brokenInside, footOf, linesOf, operationsOf } from './words.ts'

type Send = (action: Action) => void

export function canvasClassOf(view: View): string {
  return `canvas lens-${view.lens}`
}

export function drawing(
  placed: Placed,
  view: View,
  send: Send,
): SVGTemplateResult {
  const touching = touchingOf(placed, view)
  const programs = placed.boxes.filter((box) => box.node.kind === 'program')
  const containers = placed.boxes.filter(
    (box) => box.node.kind === 'module' && box.node.isExpanded,
  )
  const leaves = placed.boxes.filter(
    (box) => !programs.includes(box) && !containers.includes(box),
  )
  const roles = rolesOf(programs)

  return svg`
    <defs>
      <pattern id="refused" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect class="refused-ground" width="7" height="7" />
        <line class="refused-line" x1="0" y1="0" x2="0" y2="7" />
      </pattern>
      <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect class="hatch-ground" width="6" height="6" />
        <line class="hatch-line" x1="0" y1="0" x2="0" y2="6" />
      </pattern>
    </defs>
    ${repeat(
      programs,
      (box) => box.node.id,
      (box) =>
        svg`<g style=${roleOf(roles, box.node.id)}>${container(box, view, touching, send)}</g>`,
    )}
    ${programs.map((box) => levels(box, placed))}
    ${repeat(
      containers,
      (box) => box.node.id,
      (box) =>
        svg`<g style=${roleOf(roles, box.node.id)}>${container(box, view, touching, send)}${levels(box, placed)}</g>`,
    )}
    <g class="lines">
      ${repeat(
        placed.lines,
        (line) => line.id,
        (line) =>
          svg`<g style=${roleOf(roles, line.arrow.from)}>${drawnLine(line, view, touching, send)}</g>`,
      )}
    </g>
    ${repeat(
      leaves,
      (box) => box.node.id,
      (box) =>
        svg`<g style=${roleOf(roles, box.node.id)}>${leaf(box, view, touching, send)}</g>`,
    )}
    ${placed.lines
      .filter(
        (line) =>
          line.arrow.id === view.hovered && sourcesOf(line.arrow).length > 0,
      )
      .slice(0, 1)
      .map((line) => popover(line.arrow, line.points))}
  `
}

const ROLES = 4

function rolesOf(programs: readonly Box[]): ReadonlyMap<string, string> {
  return new Map(
    programs.flatMap((box, index) =>
      below(box.node).map(
        (id) => [id, `--role: var(--role-${String(index % ROLES)})`] as const,
      ),
    ),
  )
}

function roleOf(roles: ReadonlyMap<string, string>, id: string): string {
  return roles.get(id) ?? ''
}

type Touching = {
  lines: ReadonlySet<string>
  boxes: ReadonlySet<string>
  isDimming: boolean
} | null

function touchingOf(placed: Placed, view: View): Touching {
  const focus = view.hovered ?? focusedId(view)
  if (focus === null) return null
  const lit = placed.lines.filter(
    (line) =>
      line.arrow.from === focus ||
      line.arrow.to === focus ||
      line.arrow.id === focus,
  )

  return {
    lines: new Set(lit.map((line) => line.arrow.id)),
    boxes: new Set([
      ...familyOf(placed, focus),
      ...lit.flatMap((line) => [line.arrow.from, line.arrow.to]),
    ]),
    isDimming: view.hovered !== null,
  }
}

function familyOf(placed: Placed, id: string): string[] {
  const family: string[] = []
  const visit = (node: Node, above: string[]): void => {
    if (node.id === id) family.push(...above, ...below(node))
    childrenOf(node).forEach((child) => {
      visit(child, [...above, node.id])
    })
  }
  placed.boxes
    .filter((box) => box.node.kind === 'program')
    .forEach((box) => {
      visit(box.node, [])
    })

  return family
}

function below(node: Node): string[] {
  return [node.id, ...childrenOf(node).flatMap(below)]
}

function focusedId(view: View): string | null {
  const selection = view.selection

  return selection === null || selection.kind === 'rule' ? null : selection.id
}

function isPicked(view: View, id: string): boolean {
  return view.selection?.kind !== 'rule' && view.selection?.id === id
}

function place(box: { x: number; y: number }): string {
  return `transform: translate(${n(box.x)}px, ${n(box.y)}px)`
}

function frame(box: { width: number; height: number }): string {
  return `width: ${n(box.width)}px; height: ${n(box.height)}px`
}

function classes(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(' ')
}

function quietOf(box: Box, touching: Touching): boolean {
  const node = box.node
  const isQuiet = 'isQuiet' in node && node.isQuiet
  if (node.kind === 'module' && node.refusal !== null) return false

  return (
    isQuiet ||
    (touching !== null &&
      touching.isDimming &&
      !touching.boxes.has(node.id) &&
      node.kind !== 'program')
  )
}

function container(
  box: Box,
  view: View,
  touching: Touching,
  send: Send,
): SVGTemplateResult {
  const node = box.node
  if (node.kind === 'program') {
    const broken = node.program.rules.filter((rule) => !rule.is_kept).length

    return svg`
      <g class="program" style=${place(box)}>
        <rect class="program-frame" style=${frame(box)} rx="18" />
        <text x="22" y="32"><tspan class="program-name">${node.program.name}</tspan><tspan class="program-path" dx="10">${node.program.path}</tspan>${
          node.program.change === null
            ? nothing
            : svg`<tspan class=${`program-change ${node.program.change}`} dx="10">${node.program.change === 'added' ? 'added: not in the base' : 'removed'}</tspan>`
        }</text>
        ${
          broken === 0
            ? nothing
            : svg`<text class="program-broken" x=${box.width - 22} y="32" text-anchor="end">${broken === 1 ? '1 rule broken' : `${n(broken)} rules broken`}</text>`
        }
      </g>
    `
  }
  if (node.kind !== 'module') return svg``

  return svg`
    <g
      class=${classes('box', 'container', changeClass(node.module.change), node.breaksInside > 0 && 'breaks-inside', quietOf(box, touching) && 'quiet', isPicked(view, node.id) && 'picked')}
      style=${place(box)}
      @click=${stop(() => {
        send({ type: 'select', selection: { kind: 'module', id: node.id } })
      })}
      @dblclick=${stop(() => {
        send({ type: 'toggle', id: node.id })
      })}
      @pointerenter=${() => {
        send({ type: 'hover', id: node.id })
      }}
      @pointerleave=${() => {
        send({ type: 'hover', id: null })
      }}
    >
      <rect class="container-frame" style=${frame(box)} rx="14" />
      ${chevron(true, () => {
        send({ type: 'toggle', id: node.id })
      })}
      <text class="title" x=${SIZE.pad + SIZE.chevron} y="22">${node.title}</text>
      <text class="foot" x=${box.width - SIZE.pad} y="22" text-anchor="end">${footOf(node.operationCount, node.implementationLines)}${breaksOf(node.breaksInside)}</text>
      ${changeDot(box.width, node.module.change)}
    </g>
  `
}

function leaf(
  box: Box,
  view: View,
  touching: Touching,
  send: Send,
): SVGTemplateResult {
  const node = box.node
  const isQuiet = quietOf(box, touching)
  switch (node.kind) {
    case 'module':
      return moduleLeaf(box, node, isQuiet, view, send)
    case 'card':
      return cardLeaf(box, node, isQuiet, view, send)
    case 'tests':
      return testsLeaf(box, node, view, send)
    case 'program':
      return svg``
  }
}

function moduleLeaf(
  box: Box,
  node: ModuleNode,
  isQuiet: boolean,
  view: View,
  send: Send,
): SVGTemplateResult {
  return svg`
    <g
      class=${classes('box', 'module', changeClass(node.module.change), node.breaksInside > 0 && 'breaks-inside', isQuiet && 'quiet', isPicked(view, node.id) && 'picked')}
      style=${place(box)}
      tabindex="0"
      role="button"
      aria-label=${`${node.title}: ${footOf(node.operationCount, node.implementationLines)}`}
      @click=${stop(() => {
        send({ type: 'select', selection: { kind: 'module', id: node.id } })
      })}
      @dblclick=${stop(() => {
        if (node.isExpandable) send({ type: 'toggle', id: node.id })
      })}
      @keydown=${(event: KeyboardEvent) => {
        if (event.key === 'Enter') send({ type: 'toggle', id: node.id })
      }}
      @pointerenter=${() => {
        send({ type: 'hover', id: node.id })
      }}
      @pointerleave=${() => {
        send({ type: 'hover', id: null })
      }}
    >
      <rect class="body" style=${frame(box)} rx="12" />
      ${
        node.isExpandable
          ? chevron(false, () => {
              send({ type: 'toggle', id: node.id })
            })
          : nothing
      }
      <text class="title" x=${SIZE.pad + (node.isExpandable ? SIZE.chevron : 0)} y="22">${node.title}</text>
      ${changeDot(box.width, node.module.change)}
      ${rows(box, SIZE.head, view, send)}
      ${tagLines(box, send)}
      ${chips(box)}
      ${implementation(box, node)}
      ${guarded(box, node)}
      ${refused(box, node)}
    </g>
  `
}

function cardLeaf(
  box: Box,
  node: CardNode,
  isQuiet: boolean,
  view: View,
  send: Send,
): SVGTemplateResult {
  const symbol = node.symbol
  const kind = symbol?.kind ?? 'function'
  const change = symbol?.change ?? null

  return svg`
    <g
      class=${classes('box', 'card', `kind-${kind}`, changeClass(change), isQuiet && 'quiet', isPicked(view, node.id) && 'picked')}
      style=${place(box)}
      @click=${stop(() => {
        if (symbol !== null)
          send({
            type: 'select',
            selection: { kind: 'symbol', id: symbol.id },
          })
      })}
      @pointerenter=${() => {
        send({ type: 'hover', id: node.id })
      }}
      @pointerleave=${() => {
        send({ type: 'hover', id: null })
      }}
    >
      <rect class="body" style=${frame(box)} rx="10" />
      <rect class="badge" x=${SIZE.pad} y="8" width="16" height="16" rx="4" />
      <text class="badge-letter" x=${SIZE.pad + 8} y="20" text-anchor="middle">${BADGES[kind]}</text>
      <text class=${classes('title', isAbstract(kind) && 'abstract')} x=${SIZE.pad + SIZE.badge + 2} y="21">${node.title}</text>
      ${changeDot(box.width, change)}
      ${ruleDot(box.width - (change === null ? 12 : 24), 12, node.broken, send)}
      ${rows(box, SIZE.cardHead, view, send)}
    </g>
  `
}

function testsLeaf(
  box: Box,
  node: TestsNode,
  view: View,
  send: Send,
): SVGTemplateResult {
  return svg`
    <g
      class=${classes('box', 'tests', isPicked(view, node.id) && 'picked')}
      style=${place(box)}
      @click=${stop(() => {
        send({ type: 'select', selection: { kind: 'module', id: node.id } })
      })}
      @pointerenter=${() => {
        send({ type: 'hover', id: node.id })
      }}
      @pointerleave=${() => {
        send({ type: 'hover', id: null })
      }}
    >
      <rect class="body" style=${frame(box)} rx="10" />
      <text class="title" x=${SIZE.pad} y="20">${node.module.name}</text>
      <text class="foot" x=${SIZE.pad} y="37">${node.module.path}</text>
    </g>
  `
}

function rows(
  box: Box,
  top: number,
  view: View,
  send: Send,
): SVGTemplateResult {
  const lines = box.rows.length + (box.more > 0 ? 1 : 0)
  if (lines === 0) return svg``

  return svg`
    <line class="rule" x1="0" x2=${box.width} y1=${top} y2=${top} />
    ${box.rows.map((row, index) => rowLine(row, top + 18 + index * SIZE.row, box.width, view, send))}
    ${
      box.more > 0
        ? svg`<text class="more" x=${SIZE.pad + 14} y=${top + 18 + box.rows.length * SIZE.row}>and ${box.more} more</text>`
        : nothing
    }
  `
}

function rowLine(
  row: Row,
  y: number,
  width: number,
  view: View,
  send: Send,
): SVGTemplateResult {
  const symbol = row.symbol
  const isRowPicked = symbol !== null && isSelected(view, 'symbol', symbol)

  return svg`
    <g
      class=${classes('row', !row.isPublic && 'private', changeClass(row.change), symbol !== null && 'pickable', isRowPicked && 'picked')}
      @click=${stop(() => {
        if (symbol !== null)
          send({ type: 'select', selection: { kind: 'symbol', id: symbol } })
      })}
    >
      <rect class="row-hit" x="4" y=${y - 13} width=${width - 8} height=${SIZE.row - 1} rx="5" />
      ${ruleDot(width - 12, y - 4, row.broken, send)}
      ${
        row.kind === null
          ? svg`<text class="mark" x=${SIZE.pad} y=${y}>${row.isPublic ? '+' : '−'}</text>
              <text class="row-text" x=${SIZE.pad + 14} y=${y}>${row.text}</text>`
          : row.kind === 'method'
            ? svg`<text class="row-text method" x=${SIZE.pad + 19} y=${y}>${row.text}</text>`
            : svg`<rect class=${`row-badge kind-${row.kind}`} x=${SIZE.pad - 2} y=${y - 11} width="14" height="14" rx="4" />
              <text class=${`row-badge-letter kind-${row.kind}`} x=${SIZE.pad + 5} y=${y - 1} text-anchor="middle">${BADGES[row.kind]}</text>
              <text class=${classes('row-text', isAbstract(row.kind) && 'abstract')} x=${SIZE.pad + 19} y=${y}>${row.text}</text>`
      }
    </g>
  `
}

function chevron(isOpen: boolean, toggle: () => void): SVGTemplateResult {
  return svg`
    <g class="chevron" @click=${stop(toggle)}>
      <rect class="chevron-hit" x="6" y="8" width="22" height="22" rx="6" />
      <path d=${isOpen ? 'M13 17l4 4 4-4' : 'M15 15l4 4-4 4'} transform=${isOpen ? '' : 'translate(-1,-2)'} />
    </g>
  `
}

function changeDot(width: number, change: Change | null): SVGTemplateResult {
  if (change === null) return svg``

  return svg`<circle class=${`dot ${change}`} cx=${width - 12} cy="12" r="4" />`
}

function ruleDot(
  x: number,
  y: number,
  broken: readonly Rule[],
  send: Send,
): SVGTemplateResult {
  const first = broken[0]
  if (first === undefined) return svg``

  return svg`
    <circle
      class="rule-dot"
      cx=${x}
      cy=${y}
      r="3.5"
      @click=${stop(() => {
        send({ type: 'select', selection: { kind: 'rule', id: first.id } })
      })}
    ><title>${broken.map((rule) => rule.name).join('\n')}</title></circle>
  `
}

function changeClass(change: Change | null): string | false {
  return change !== null && `is-${change}`
}

function drawnLine(
  line: Line,
  view: View,
  touching: Touching,
  send: Send,
): SVGTemplateResult {
  const arrow = line.arrow
  const marks = line.marks
  const points = marks === null ? line.points : toSpine(line.points, marks)
  const path = rounded(points)

  return svg`
    <g
      class=${lineClass(arrow, view, touching)}
      @click=${stop(() => {
        send({ type: 'select', selection: { kind: 'arrow', id: arrow.id } })
      })}
      @pointerenter=${() => {
        send({ type: 'hover', id: arrow.id })
      }}
      @pointerleave=${() => {
        send({ type: 'hover', id: null })
      }}
    >
      <path class="hit" d=${path} />
      <path class="stroke" d=${path} />
      ${marks === null ? heads(arrow.kind, line.points) : split(arrow, marks)}
      ${line.label === null ? nothing : svg`<text class="multiplicity" x=${line.label.x + 3} y=${line.label.y + 11}>${arrow.multiplicity}</text>`}
    </g>
  `
}

function lineClass(arrow: Arrow, view: View, touching: Touching): string {
  const isLit = isTouched(touching, arrow.id)
  const isLinePicked = isSelected(view, 'arrow', arrow.id)

  return classes(
    'line',
    `kind-${arrow.kind}`,
    arrow.breaks.length > 0 && 'broken',
    changeClass(arrow.change),
    (isLit || isLinePicked) && 'lit',
    isFaint(touching, isLit) && 'faint',
    arrow.isQuiet && 'quiet',
    arrow.isFromRoot && 'root',
  )
}

function isTouched(touching: Touching, id: string): boolean {
  return touching?.lines.has(id) ?? false
}

function isFaint(touching: Touching, isLit: boolean): boolean {
  return touching?.isDimming === true && !isLit
}

function isAbstract(kind: Symbol['kind'] | null): boolean {
  return kind === 'protocol' || kind === 'type'
}

const SPINE = 14

function spineOf(marks: Marks): number {
  return marks.side === 'WEST' ? marks.x - SPINE : marks.x + SPINE
}

function toSpine(points: readonly Point[], marks: Marks): Point[] {
  const end = points.at(-1)
  if (end === undefined) return [...points]
  if (marks.top === null)
    return [...points.slice(0, -1), { x: spineOf(marks), y: end.y }]
  const above = marks.top - SPINE

  return [
    ...points.slice(0, -1),
    { x: end.x, y: above },
    { x: spineOf(marks), y: above },
  ]
}

function split(arrow: Arrow, marks: Marks): SVGTemplateResult {
  const spine = spineOf(marks)
  const top = marks.top === null ? Math.min(...marks.ys) : marks.top - SPINE
  const bottom = Math.max(...marks.ys)

  return svg`
    <path class="stroke" d=${`M${n(spine)},${n(top)}V${n(bottom)}`} />
    ${marks.ys.map((y) => {
      const tip = { x: marks.x, y }
      const from = { x: spine, y }

      return svg`
        <path class="stroke" d=${`M${at(from)}L${at(tip)}`} />
        ${
          arrow.kind === 'realization'
            ? svg`<path class="head hollow" d=${triangle(tip, from)} />`
            : svg`<path class="head open" d=${open(tip, from)} />`
        }
      `
    })}
  `
}

const POPOVER_WIDTH = 380
const POPOVER_ROWS = 5

function popover(arrow: Arrow, points: readonly Point[]): SVGTemplateResult {
  const middle = points[Math.floor(points.length / 2)] ?? { x: 0, y: 0 }
  const lines = sourcesOf(arrow)
  const shown = lines.slice(0, POPOVER_ROWS)
  const more = lines.length - shown.length
  const height = 16 + shown.length * 38 + (more > 0 ? 18 : 0)

  return svg`
    <foreignObject class="popover" x=${middle.x + 12} y=${middle.y - height / 2} width=${POPOVER_WIDTH} height=${height}>
      <div xmlns="http://www.w3.org/1999/xhtml" class="popover-body">
        ${shown.map(
          (each) =>
            html`<div class="popover-import">
              <span class="where">${each.path}:${each.line}</span>
              <code>${each.text}</code>
            </div>`,
        )}
        ${more > 0 ? html`<p class="more">and ${more} more: click to see them</p>` : nothing}
      </div>
    </foreignObject>
  `
}

function sourcesOf(arrow: Arrow): Source[] {
  return [
    ...arrow.realizes.flatMap((relation) => relation.wiring),
    ...arrow.imports,
  ]
}

function breaksOf(count: number): SVGTemplateResult | typeof nothing {
  return count === 0
    ? nothing
    : svg`<tspan class="broken-inside">${withBreaks(count)}</tspan>`
}

function flow(bands: readonly BandBox[]): SVGTemplateResult {
  const columns = Map.groupBy(bands, (band) => band.x)

  return svg`${[...columns.values()].map((column) => {
    const sorted = [...column].sort((a, b) => a.y - b.y)
    const first = sorted[0]
    const last = sorted.at(-1)
    if (first === undefined || last === undefined || sorted.length < 2)
      return nothing
    const x = first.x + 9

    return svg`
      <line class="rail" x1=${x} y1=${first.y + 8} x2=${x} y2=${last.y + last.height - 8} />
      ${sorted.slice(0, -1).map((band) => {
        const y = band.y + band.height + 1
        return svg`<path class="downward" d=${`M${n(x - 5)},${n(y - 4)}L${n(x)},${n(y + 1)}L${n(x + 5)},${n(y - 4)}`} />`
      })}
    `
  })}`
}

function levels(owner: Box, placed: Placed): SVGTemplateResult {
  const bands = placed.bands.filter((band) => band.owner === owner.node.id)
  const walls =
    owner.node.kind === 'program' || owner.node.kind === 'module'
      ? owner.node.walls
      : []

  return svg`
    <g class="bands">
      ${bands.map(
        (band) => svg`
          <rect class="band" x=${band.x} y=${band.y} width=${band.width} height=${band.height} rx="10" />
          <text class="band-title" x=${band.x + 20} y=${band.y + band.height / 2 + 4}>${band.title}</text>
        `,
      )}
      ${flow(bands)}
    </g>
    ${walls.map(([a, b]) => wall(placed, a, b))}
  `
}

function wall(placed: Placed, a: string, b: string): SVGTemplateResult {
  const one = placed.boxes.find((box) => box.node.id === a)
  const other = placed.boxes.find((box) => box.node.id === b)
  if (one === undefined || other === undefined) return svg``
  const [left, right] = one.x <= other.x ? [one, other] : [other, one]
  const [upper, lower] = one.y <= other.y ? [one, other] : [other, one]
  const across = right.x - (left.x + left.width)
  const down = lower.y - (upper.y + upper.height)
  if (across >= down) {
    const x = left.x + left.width + across / 2
    const top = Math.min(left.y, right.y) - 4
    const bottom = Math.max(left.y + left.height, right.y + right.height) + 4
    return svg`<line class="wall" x1=${n(x)} y1=${n(top)} x2=${n(x)} y2=${n(bottom)} />`
  }
  const y = upper.y + upper.height + down / 2
  const start = Math.min(upper.x, lower.x) - 4
  const end = Math.max(upper.x + upper.width, lower.x + lower.width) + 4
  return svg`<line class="wall" x1=${n(start)} y1=${n(y)} x2=${n(end)} y2=${n(y)} />`
}

function lock(x: number, y: number, kind: string): SVGTemplateResult {
  return svg`<g class=${kind}><path class="lock-shackle" d=${`M${n(x + 1.5)},${n(y + 4)}v-1.6a2.5,2.5 0 0 1 5,0v1.6`} /><rect class="lock-body" x=${x} y=${y + 4} width="8" height="6" rx="1.4" /></g>`
}

function guarded(box: Box, node: ModuleNode): SVGTemplateResult {
  if (node.guard.length === 0) return svg``
  const right = box.width - SIZE.pad - (node.module.change === null ? 0 : 14)

  return svg`
    ${lock(right - 8, 11, 'guard-lock')}
    <text class="guard" x=${right - 13} y="22" text-anchor="end">${node.guard.join(', ')}</text>
  `
}

function refused(box: Box, node: ModuleNode): SVGTemplateResult {
  if (node.refusal === null) return svg``

  return svg`
    <rect class="refused" style=${frame(box)} rx="12" />
    <text class="refusal" x=${box.width} y="-7" text-anchor="end">${node.refusal}</text>
  `
}

function tagLines(box: Box, send: Send): SVGTemplateResult {
  const top = SIZE.head + rowsHeight(box)

  return svg`${box.tags.map((line, index) => {
    const y = top + index * SIZE.chips
    const last = line.chips.at(-1)

    return svg`
      <text class="tag-label" x=${SIZE.pad} y=${y + 15}>${line.label}</text>
      ${line.chips.map(
        ({ tag, x, width }) => svg`
          <g
            class="tag"
            @click=${stop(() => {
              send({
                type: 'select',
                selection: {
                  kind: 'symbol',
                  id: tag.symbol.split('#')[0] ?? tag.symbol,
                },
              })
            })}
          >
            <rect class="tag-body" x=${x} y=${y + 2} width=${width} height="18" rx="9" />
            <rect class=${`row-badge kind-${tag.kind}`} x=${x + 4} y=${y + 5} width="12" height="12" rx="3" />
            <text class=${`row-badge-letter kind-${tag.kind}`} x=${x + 10} y=${y + 14} text-anchor="middle">${BADGES[tag.kind]}</text>
            <text class=${classes('tag-text', isAbstract(tag.kind) && 'abstract')} x=${x + 20} y=${y + 15}>${tag.name}</text>
          </g>
        `,
      )}
      ${
        line.rest === 0 || last === undefined
          ? nothing
          : svg`<text class="tag-label" x=${last.x + last.width + 6} y=${y + 15}>+${line.rest}</text>`
      }
    `
  })}`
}

function chips(box: Box): SVGTemplateResult {
  const top = SIZE.head + rowsHeight(box) + tagsHeight(box.tags) + 2

  return svg`${box.chips.map(
    ({ library, x, width }) => svg`
      <g class=${classes('chip', library.isConfined && 'confined', library.isBroken && 'broken')}>
        <rect class="chip-body" x=${x} y=${top} width=${width} height="18" rx="9" />
        ${
          library.isConfined
            ? svg`<path class="lock-shackle" d=${`M${n(x + 9.5)},${n(top + 8)}v-1.6a2.5,2.5 0 0 1 5,0v1.6`} /><rect class="lock-body" x=${x + 8} y=${top + 8} width="8" height="6" rx="1.4" />`
            : nothing
        }
        <text class="chip-text" x=${x + (library.isConfined ? 20 : 8)} y=${top + 13}>${library.name}</text>
      </g>
    `,
  )}`
}

function implementation(box: Box, node: ModuleNode): SVGTemplateResult {
  const top =
    SIZE.head + rowsHeight(box) + tagsHeight(box.tags) + chipsHeight(box.chips)
  const height = implementationHeight(node.implementationLines)
  const baseline = top + height - 6

  return svg`
    <rect class=${classes('implementation', node.implementationLines === 0 && 'empty')} x=${SIZE.pad} y=${top} width=${box.width - SIZE.pad * 2} height=${height} rx="5" />
    ${node.isSealed ? lock(box.width - SIZE.pad - 14, top + 4, 'seal') : nothing}
    <text class="foot operations" x=${SIZE.pad + 8} y=${baseline}>${operationsOf(node.operationCount)}${node.breaksInside === 0 ? nothing : svg`<tspan class="broken-inside"> · ${brokenInside(node.breaksInside)}</tspan>`}</text>
    <text class="implementation-lines" x=${box.width - SIZE.pad - 8} y=${baseline} text-anchor="end">${linesOf(node.implementationLines)}</text>
  `
}

interface Point {
  x: number
  y: number
}

function rounded(points: readonly Point[]): string {
  const [first, ...rest] = points
  if (first === undefined) return ''
  let path = `M${at(first)}`
  rest.forEach((point, index) => {
    const before = points[index] ?? first
    const after = rest[index + 1]
    if (after === undefined) {
      path += `L${at(point)}`
      return
    }
    const radius = Math.min(
      7,
      distance(before, point) / 2,
      distance(point, after) / 2,
    )
    const into = toward(point, before, radius)
    const out = toward(point, after, radius)
    path += `L${at(into)}Q${at(point)} ${at(out)}`
  })

  return path
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function toward(from: Point, to: Point, length: number): Point {
  const total = distance(from, to)

  return total === 0
    ? from
    : {
        x: from.x + ((to.x - from.x) / total) * length,
        y: from.y + ((to.y - from.y) / total) * length,
      }
}

function heads(
  kind: Arrow['kind'],
  points: readonly Point[],
): SVGTemplateResult {
  const end = points[points.length - 1]
  const beforeEnd = points[points.length - 2]
  const start = points[0]
  const afterStart = points[1]
  if (
    end === undefined ||
    beforeEnd === undefined ||
    start === undefined ||
    afterStart === undefined
  ) {
    return svg``
  }
  switch (kind) {
    case 'composition':
      return svg`<path class="head solid" d=${diamond(start, afterStart)} />`
    case 'inheritance':
    case 'realization':
      return svg`<path class="head hollow" d=${triangle(end, beforeEnd)} />`
    case 'association':
    case 'dependency':
      return svg`<path class="head open" d=${open(end, beforeEnd)} />`
  }
}

function along(tip: Point, from: Point, back: number, side: number): string {
  const length = distance(tip, from) || 1
  const ux = (tip.x - from.x) / length
  const uy = (tip.y - from.y) / length

  return at({
    x: tip.x - ux * back - uy * side,
    y: tip.y - uy * back + ux * side,
  })
}

function open(tip: Point, from: Point): string {
  return `M${along(tip, from, 10, 5)}L${at(tip)}L${along(tip, from, 10, -5)}`
}

function triangle(tip: Point, from: Point): string {
  return `M${at(tip)}L${along(tip, from, 11, 6)}L${along(tip, from, 11, -6)}Z`
}

function diamond(tip: Point, from: Point): string {
  return `M${at(tip)}L${along(tip, from, 7, 4.5)}L${along(tip, from, 14, 0)}L${along(tip, from, 7, -4.5)}Z`
}

function n(value: number): string {
  return String(Math.round(value * 10) / 10)
}

function at(point: Point): string {
  return `${n(point.x)},${n(point.y)}`
}

function stop(act: () => unknown): (event: Event) => void {
  return (event) => {
    event.stopPropagation()
    act()
  }
}
