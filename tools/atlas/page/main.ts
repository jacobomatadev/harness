import { select } from 'd3-selection'
import 'd3-transition'
import { zoom, zoomIdentity, zoomTransform, type ZoomBehavior } from 'd3-zoom'
import {
  html,
  nothing,
  render,
  type SVGTemplateResult,
  type TemplateResult,
} from 'lit-html'
import type { Structure } from '../structure/document.ts'
import { canvasClassOf, drawing } from './draw.ts'
import {
  compared,
  editor,
  languageOf,
  openingsOf,
  type File,
  type Opening,
  type Version,
} from './editor.ts'
import { elk } from './elk.ts'
import { tokensOf } from './highlight.ts'
import { CHECK, COLLAPSE, EXPAND, FIT, HELP, REFRESH } from './icons.ts'
import { loudArea, placed, type Font, type Placed } from './layout.ts'
import { legend, rules } from './menus.ts'
import {
  childrenOf,
  Code,
  fadedRoots,
  LENSES,
  sceneOf,
  type Scene,
} from './scene.ts'
import {
  fromHash,
  TABS,
  reduce,
  toHash,
  type Action,
  type Lens,
  type View,
} from './view.ts'
import { LENS_TITLES, rulesOf } from './words.ts'

type Reading =
  | { state: 'reading' }
  | { state: 'read'; code: Code }
  | { state: 'failed'; reason: string }

const context = document.createElement('canvas').getContext('2d')

let reading: Reading = { state: 'reading' }
let view: View = fromHash(window.location.hash)
let scene: Scene | null = null
let placement: Placed | null = null
let laidFor = ''
let zoomer: ZoomBehavior<SVGSVGElement, unknown> | null = null
let isMoving = false
let readAt: Date | null = null
let asking = new AbortController()
let isLaying = false
let isFramed = false
const files = new Map<string, File>()
let active = 0
let shownAt = ''
const WIDTH = 'atlas.editor-width'
let editorWidth: number | null = savedWidth()
let keptFor = ''
const MARGIN = 24
const NARROW = 1000
const TIME = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
})
const SMALLEST = 0.62
const UNNOTICED = 150

function measure(text: string, font: Font): number {
  if (context === null)
    throw new Error('This browser gives no canvas to measure text with')
  const style = styleOf(font)
  context.font = style.font
  context.letterSpacing = style.letterSpacing

  return context.measureText(text).width
}

const styles = new Map<Font, { font: string; letterSpacing: string }>()

function styleOf(font: Font): { font: string; letterSpacing: string } {
  const known = styles.get(font)
  if (known !== undefined) return known
  const probe = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  probe.setAttribute('class', 'canvas probe')
  const text = document.createElementNS('http://www.w3.org/2000/svg', 'text')
  text.setAttribute('class', font)
  probe.append(text)
  document.body.append(probe)
  const computed = getComputedStyle(text)
  const style = { font: computed.font, letterSpacing: computed.letterSpacing }
  probe.remove()
  styles.set(font, style)

  return style
}

async function read(): Promise<void> {
  asking.abort()
  asking = new AbortController()
  const { signal } = asking
  reading = reading.state === 'read' ? reading : { state: 'reading' }
  files.clear()
  paint()
  const answer = await fetch(`/structure.json${window.location.search}`, {
    signal,
  })
    .then(async (response) => ({
      isRead: response.ok,
      body: await response.text(),
    }))
    .catch((error: unknown) => ({ isRead: false, body: String(error) }))
  if (signal.aborted) return
  reading = answer.isRead
    ? parsed(answer.body)
    : { state: 'failed', reason: answer.body }
  readAt = new Date()
  if (reading.state === 'read')
    view = reduce(view, { type: 'reveal', ids: arrivingAt(reading.code) })
  laidFor = ''
  await update()
}

function arrivingAt(code: Code): string[] {
  return [
    ...(view.lens !== 'map' && view.expanded.size === 0
      ? LENSES[view.lens].opens(code)
      : []),
    ...holding(code, view.selection),
  ]
}

function holding(code: Code, selection: View['selection']): string[] {
  if (selection?.kind === 'module') return code.ancestorsOf(selection.id)
  const module =
    selection?.kind === 'symbol'
      ? code.symbols.get(selection.id)?.module
      : undefined

  return module === undefined ? [] : [module, ...code.ancestorsOf(module)]
}

function parsed(body: string): Reading {
  try {
    return { state: 'read', code: new Code(JSON.parse(body) as Structure) }
  } catch (error) {
    return {
      state: 'failed',
      reason: `${String(error)}\n\n${body.slice(0, 2000)}`,
    }
  }
}

function send(action: Action): void {
  void sent(action)
}

async function sent(action: Action): Promise<void> {
  view = reduce(view, action)
  if (action.type === 'select' || action.type === 'fold') active = 0
  if (action.type !== 'hover')
    window.history.replaceState(null, '', `#${toHash(view)}`)
  await update()
}

function expandOrCollapse(code: Code): void {
  void sent(
    isAllExpanded(code)
      ? { type: 'collapse' }
      : { type: 'reveal', ids: code.folders() },
  ).then(() => {
    fit(true)
  })
}

function isAllExpanded(code: Code): boolean {
  return code.folders().every((id) => view.expanded.has(id))
}

async function update(): Promise<void> {
  if (reading.state !== 'read') {
    paint()
    return
  }
  scene = sceneOf(reading.code, view)
  const isStacked = stageWidth() < NARROW
  const key = JSON.stringify([view.lens, [...view.expanded].sort(), isStacked])
  if (key !== laidFor || placement === null) {
    const isFirst = placement === null
    laidFor = key
    isLaying = true
    const noticed = window.setTimeout(paint, UNNOTICED)
    const asked = scene
    try {
      const fresh = await placed(asked, elk, measure, {
        isNested: LENSES[view.lens].hasNestedModules,
        isStacked,
      })
      if (laidFor !== key) return
      placement = asked === scene ? fresh : refreshed(fresh, scene)
    } catch (error) {
      reading = {
        state: 'failed',
        reason: `Could not lay out the drawing: ${String(error)}`,
      }
      paint()
      return
    } finally {
      window.clearTimeout(noticed)
      if (laidFor === key) isLaying = false
    }
    paint()
    if (isFirst) fit(false)
    settle()
    return
  }
  placement = refreshed(placement, scene)
  paint()
}

function refreshed(previous: Placed, fresh: Scene): Placed {
  const nodes = new Map<string, Placed['boxes'][number]['node']>()
  const visit = (node: Placed['boxes'][number]['node']): void => {
    nodes.set(node.id, node)
    childrenOf(node).forEach(visit)
  }
  fresh.programs.forEach(visit)
  const arrows = new Map(fresh.arrows.map((arrow) => [arrow.id, arrow]))

  return {
    ...previous,
    boxes: previous.boxes.map((box) => ({
      ...box,
      node: nodes.get(box.node.id) ?? box.node,
    })),
    lines: previous.lines.map((line) => ({
      ...line,
      arrow: arrows.get(line.arrow.id) ?? line.arrow,
    })),
  }
}

function stageWidth(): number {
  return (
    document.querySelector('main.stage')?.getBoundingClientRect().width ??
    window.innerWidth
  )
}

function settle(): void {
  isMoving = true
  paint()
  window.setTimeout(() => {
    isMoving = false
    paint()
  }, 320)
}

function fit(isAnimated: boolean): void {
  const canvas = document.querySelector<SVGSVGElement>('svg.canvas')
  if (canvas === null || placement === null || zoomer === null) return
  const { width, height } = canvas.getBoundingClientRect()
  const loud = loudArea(
    placement,
    reading.state === 'read' ? fadedRoots(reading.code, view.lens) : new Set(),
  )
  const area =
    loud === null
      ? { x: 0, y: 0, width: placement.width, height: placement.height }
      : {
          x: loud.x - 24,
          y: loud.y - 60,
          width: loud.width + 48,
          height: loud.height + 84,
        }
  const fits = Math.min(
    1.1,
    (width - 48) / area.width,
    (height - 48) / area.height,
  )
  const scale = Math.max(SMALLEST, fits)
  const along = (room: number, from: number, size: number): number =>
    size * scale <= room - 48
      ? (room - size * scale) / 2 - from * scale
      : 24 - from * scale
  const target = zoomIdentity
    .translate(
      along(width, area.x, area.width),
      along(height, area.y, area.height),
    )
    .scale(scale)
  const behavior = zoomer
  const selection = select(canvas)
  if (isAnimated) {
    selection
      .transition()
      .duration(260)
      .call((moving) => {
        behavior.transform(moving, target)
      })
  } else {
    behavior.transform(selection, target)
  }
  isFramed = true
}

function lensOf(lens: Lens): void {
  if (reading.state !== 'read') return
  void sent({
    type: 'lens',
    lens,
    expanded: lens === 'map' ? view.expanded : LENSES[lens].opens(reading.code),
  }).then(() => {
    fit(true)
  })
}

function changesOf(code: Code): number {
  return code.programs.reduce(
    (sum, program) =>
      sum +
      (program.change === null ? 0 : 1) +
      program.modules.filter((module) => module.change !== null).length +
      program.symbols.filter((symbol) => symbol.change !== null).length +
      program.dependencies.filter((dependency) => dependency.change !== null)
        .length +
      program.rules.filter((rule) => rule.change !== null).length,
    0,
  )
}

function paint(): void {
  const code = reading.state === 'read' ? reading.code : null
  const opened = openings(code)
  const changes = code === null ? 0 : changesOf(code)
  render(
    html`
      <header class="bar">
        ${identity(code, changes)} ${lenses()} ${tools(code, changes)}
      </header>
      <main class=${opened.length === 0 ? 'stage' : 'stage has-editor'}>
        ${stage()} ${panel(opened)} ${menu(code)}
      </main>
    `,
    document.body,
  )
  reveal()
  keepInView()
}

function openings(code: Code | null): Opening[] {
  return code === null ||
    scene === null ||
    view.selection === null ||
    !view.isReading
    ? []
    : openingsOf(code, view.selection, scene.arrows)
}

function identity(code: Code | null, changes: number): TemplateResult {
  const base = code?.base ?? null
  const head = new URLSearchParams(window.location.search).get('head')
  const copy = head === null ? 'your copy' : html`<b>${head}</b>`

  return html`<div class="identity">
    <h1>Atlas</h1>
    <p class="base">
      ${
        base === null
          ? copy
          : changes === 0
            ? html`no changes against <b>${base}</b>`
            : html`${copy} against <b>${base}</b>`
      }
    </p>
  </div>`
}

function lenses(): TemplateResult {
  const isFiltered = view.lens === 'changes'

  return html`<nav class="lenses" aria-label="Lenses">
    ${TABS.map(
      (lens) =>
        html`<button
          class=${view.lens === lens || (isFiltered && lens === 'map') ? 'on' : ''}
          aria-pressed=${view.lens === lens}
          @click=${() => {
            lensOf(lens)
          }}
        >
          ${LENS_TITLES[lens]}
        </button>`,
    )}
  </nav>`
}

function onlyChanges(changes: number): TemplateResult | typeof nothing {
  const isFiltered = view.lens === 'changes'

  return changes === 0
    ? nothing
    : html`<button
        class=${`only-changes ${isFiltered ? 'on' : ''}`}
        aria-pressed=${isFiltered}
        title="Only what changes, on the map"
        @click=${() => {
          lensOf(isFiltered ? 'map' : 'changes')
        }}
      >
        <span class="count">${changes}</span>${LENS_TITLES.changes}
      </button>`
}

function tools(code: Code | null, changes: number): TemplateResult {
  const isReading = reading.state === 'reading' || isLaying

  return html`<div class="tools">
    ${onlyChanges(changes)} ${code === null ? nothing : rulesChip(code)}
    <div class="actions" role="group" aria-label="View">
      ${code === null ? nothing : expandAll(code)}
      ${iconButton('Fit (F)', FIT, () => {
        fit(true)
      })}
      ${iconButton(
        isReading
          ? 'Reading…'
          : `Refresh${readAt === null ? '' : `: read at ${TIME.format(readAt)}`}`,
        REFRESH,
        () => void read(),
        isReading ? 'busy' : '',
      )}
    </div>
    ${iconButton(
      'How to read it',
      HELP,
      () => {
        send({ type: 'menu', menu: 'legend' })
      },
      view.menu === 'legend' ? 'on' : '',
    )}
  </div>`
}

function expandAll(code: Code): TemplateResult {
  const isExpanded = isAllExpanded(code)

  return iconButton(
    isExpanded ? 'Collapse all' : 'Expand all',
    isExpanded ? COLLAPSE : EXPAND,
    () => {
      expandOrCollapse(code)
    },
  )
}

function iconButton(
  label: string,
  icon: TemplateResult | SVGTemplateResult,
  act: () => void,
  state = '',
): TemplateResult {
  return html`<button
    class=${`icon-button ${state}`}
    title=${label}
    aria-label=${label}
    @click=${act}
  >
    ${icon}
  </button>`
}

function rulesChip(code: Code): TemplateResult {
  const isKept = code.rules.every((rule) => rule.is_kept)

  return html`<button
    class=${`rules-chip ${isKept ? 'kept' : 'broken'} ${view.menu === 'rules' ? 'on' : ''}`}
    aria-pressed=${view.menu === 'rules'}
    @click=${() => {
      send({ type: 'menu', menu: 'rules' })
    }}
  >
    ${isKept ? CHECK : nothing}${rulesOf(code.rules)}
  </button>`
}

function stage(): TemplateResult {
  return html`<div
    class="canvas-wrap"
    @click=${(event: MouseEvent) => {
      if (event.detail < 2) send({ type: 'select', selection: null })
    }}
  >
    <svg
      class=${`${canvasClassOf(view)}${isMoving ? ' moving' : ''}`}
      role="img"
      aria-label="The modules of the code and their dependencies"
    >
      <g class="viewport">
        ${placement === null ? nothing : drawing(placement, view, send)}
      </g>
    </svg>
    ${
      reading.state === 'failed'
        ? html`<div class="failure">
            <h2>Could not read the code</h2>
            <pre>${reading.reason}</pre>
            <button @click=${() => void read()}>Retry</button>
          </div>`
        : nothing
    }
    ${reading.state === 'reading' && placement === null ? html`<p class="reading">Reading the code…</p>` : nothing}
  </div>`
}

function panel(opened: readonly Opening[]): TemplateResult | typeof nothing {
  return opened.length === 0
    ? nothing
    : html`<aside
        class="editor-panel"
        style=${editorWidth === null ? '' : `width: ${String(editorWidth)}px`}
      >
        <div class="sash" @pointerdown=${resize}></div>
        ${editor(opened, active, fileOf, {
          activate: (index) => {
            active = index
            paint()
          },
          close: () => {
            send({ type: 'select', selection: null })
          },
          edit: (path, line) => {
            void edited(path, line)
          },
        })}
      </aside>`
}

async function edited(path: string, line: number): Promise<void> {
  const asked = new URLSearchParams({ path, line: String(line) })
  const response = await fetch(`/edit?${asked.toString()}`)
  if (!response.ok) window.alert(await response.text())
}

function fileOf(path: string): File {
  const known = files.get(path)
  if (known !== undefined) return known
  const asked: File = { state: 'reading' }
  files.set(path, asked)
  void load(path)

  return asked
}

async function load(path: string): Promise<void> {
  const head = new URLSearchParams(window.location.search).get('head')
  const since = reading.state === 'read' ? reading.code.since : null
  try {
    const [after, before] = await Promise.all([
      versionOf(path, head),
      since === null
        ? null
        : versionOf(path, since).catch(() => ({ text: '', tokens: [] })),
    ])
    files.set(path, { state: 'read', lines: compared(before, after) })
  } catch (error) {
    files.set(path, {
      state: 'failed',
      reason: error instanceof Error ? error.message : String(error),
    })
  }
  paint()
}

async function versionOf(path: string, at: string | null): Promise<Version> {
  const asked = new URLSearchParams({ path })
  if (at !== null) asked.set('head', at)
  const response = await fetch(`/file?${asked.toString()}`)
  const text = await response.text()
  if (!response.ok) throw new Error(text)

  return { text, tokens: await tokensOf(text, languageOf(path)) }
}

function reveal(): void {
  const code = document.querySelector<HTMLElement>(
    '.editor .code:has(.code-line)',
  )
  const key = `${toHash(view)} ${String(active)}`
  if (code === null || key === shownAt) return
  shownAt = key
  const marked =
    code.querySelector<HTMLElement>('.code-line.marked') ??
    code.querySelector<HTMLElement>(
      '.code-line.is-added, .code-line.is-removed',
    )
  code.scrollTop =
    marked === null ? 0 : marked.offsetTop - code.clientHeight / 3
}

function resize(event: PointerEvent): void {
  const sash = event.currentTarget
  const aside = document.querySelector<HTMLElement>('.editor-panel')
  if (!(sash instanceof HTMLElement) || aside === null) return
  sash.setPointerCapture(event.pointerId)
  const move = (moved: PointerEvent): void => {
    editorWidth = Math.max(
      280,
      Math.min(window.innerWidth - 160, window.innerWidth - moved.clientX),
    )
    aside.style.width = `${String(editorWidth)}px`
  }
  sash.addEventListener('pointermove', move)
  sash.addEventListener(
    'pointerup',
    () => {
      sash.removeEventListener('pointermove', move)
      if (editorWidth !== null)
        window.localStorage.setItem(WIDTH, String(editorWidth))
    },
    { once: true },
  )
}

function savedWidth(): number | null {
  const saved = Number(window.localStorage.getItem(WIDTH))

  return saved > 0 ? saved : null
}

function keepInView(): void {
  const canvas = document.querySelector<SVGSVGElement>('svg.canvas')
  const box = view.isReading ? selectedBox() : undefined
  const key = `${String(view.isReading)} ${box?.node.id ?? ''}`
  if (canvas === null || zoomer === null || isLaying || key === keptFor) return
  keptFor = key
  if (box === undefined || isSeen(canvas, box)) return
  const behavior = zoomer
  const { width, height } = canvas.getBoundingClientRect()
  const scale = zoomTransform(canvas).k
  select(canvas)
    .transition()
    .duration(260)
    .call((moving) => {
      behavior.translateTo(
        moving,
        centreOf(box.x, box.width, width, scale),
        centreOf(box.y, box.height, height, scale),
      )
    })
}

function isSeen(canvas: SVGSVGElement, box: Placed['boxes'][number]): boolean {
  const { width, height } = canvas.getBoundingClientRect()
  const now = zoomTransform(canvas)

  return (
    now.applyX(box.x) >= MARGIN &&
    now.applyX(box.x + box.width) <= width - MARGIN &&
    now.applyY(box.y) >= MARGIN &&
    now.applyY(box.y + box.height) <= height - MARGIN
  )
}

function centreOf(
  from: number,
  size: number,
  seen: number,
  scale: number,
): number {
  return size * scale > seen - 2 * MARGIN
    ? from + (seen / 2 - MARGIN) / scale
    : from + size / 2
}

function selectedBox(): Placed['boxes'][number] | undefined {
  const selection = view.selection
  if (placement === null || selection === null) return undefined
  const owner =
    selection.kind === 'symbol' && reading.state === 'read'
      ? reading.code.symbols.get(selection.id)?.module
      : undefined

  return (
    placement.boxes.find((each) => each.node.id === selection.id) ??
    placement.boxes.find((each) => each.node.id === owner)
  )
}

function menu(code: Code | null): TemplateResult | typeof nothing {
  switch (view.menu) {
    case null:
      return nothing
    case 'legend':
      return html`<div class="menu">${legend()}</div>`
    case 'rules':
      return code === null
        ? nothing
        : html`<div class="menu">${rules(code, send)}</div>`
  }
}

function start(): void {
  paint()
  const canvas = document.querySelector<SVGSVGElement>('svg.canvas')
  const viewport = document.querySelector<SVGGElement>('g.viewport')
  if (canvas === null || viewport === null) return
  zoomer = zoom<SVGSVGElement, unknown>()
    .scaleExtent([0.2, 2.5])
    .on(
      'zoom',
      (event: { transform: { toString(): string }; sourceEvent: unknown }) => {
        viewport.setAttribute('transform', event.transform.toString())
        if (event.sourceEvent !== null) isFramed = false
      },
    )
  select(canvas).call(zoomer).on('dblclick.zoom', null)
  window.addEventListener('resize', () => {
    void update().then(() => {
      if (isFramed) fit(false)
    })
  })
  window.addEventListener('hashchange', () => {
    if (window.location.hash.slice(1) === toHash(view)) return
    view = fromHash(window.location.hash)
    active = 0
    void read().then(() => {
      fit(true)
    })
  })
  document.addEventListener('keydown', (event) => {
    if (event.target instanceof HTMLInputElement) return
    if (event.key === 'Escape') {
      const last = [...view.expanded].at(-1)
      if (view.menu !== null) send({ type: 'menu', menu: view.menu })
      else if (view.selection === null && last !== undefined)
        send({ type: 'toggle', id: last })
      else send({ type: 'select', selection: null })
    }
    if (event.key === 'f') fit(true)
  })
  void read()
}

start()
