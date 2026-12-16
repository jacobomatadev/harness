import type { ELK, ElkExtendedEdge, ElkNode, ElkPort } from 'elkjs/lib/elk-api'
import {
  childrenOf,
  type Arrow,
  type Band,
  type CardNode,
  type ProgramNode,
  type Library,
  type ModuleNode,
  type Tag,
  type Node,
  type Row,
  type Scene,
} from './scene.ts'
import { routed } from './route.ts'
import { brokenInside, linesOf } from './words.ts'

export type Measure = (text: string, font: Font) => number

export type Font =
  'title' | 'row-text' | 'foot' | 'program-name' | 'program-path'

export const SIZE = {
  pad: 12,
  head: 34,
  row: 19,
  programHead: 52,
  programPad: 22,
  cardHead: 32,
  chips: 24,
  tagLabel: 46,
  tagGap: 5,
  badge: 20,
  chevron: 18,
  maxWidth: 280,
  minWidth: 148,
  maxRows: 6,
  maxCardRows: 9,
  typeGap: 16,
}

export interface Chip {
  library: Library
  x: number
  width: number
}

export interface Box {
  node: Node
  x: number
  y: number
  width: number
  height: number
  rows: Row[]
  more: number
  chips: Chip[]
  tags: TagLine[]
  anchors: ReadonlyMap<string, number>
  column: number
  metaWidth: number
}

export interface TagChip {
  tag: Tag
  x: number
  width: number
}

export interface TagLine {
  label: string
  chips: TagChip[]
  rest: number
}

export interface Marks {
  x: number
  ys: number[]
  side: Side
  top: number | null
}

type Side = 'WEST' | 'EAST'

interface Point {
  x: number
  y: number
}

export interface Line {
  id: string
  arrow: Arrow
  marks: Marks | null
  points: { x: number; y: number }[]
  label: { x: number; y: number } | null
}

export interface BandBox {
  owner: string
  title: string
  y: number
  height: number
  x: number
  width: number
}

export interface Placed {
  boxes: Box[]
  lines: Line[]
  bands: BandBox[]
  width: number
  height: number
}

interface Sized {
  width: number
  height: number
  rows: Row[]
  more: number
  hidden: ReadonlySet<string>
  chips: Chip[]
  tags: TagLine[]
  anchors: ReadonlyMap<string, number>
  column: number
  metaWidth: number
}

const GAP = 64

const COORDINATES: Readonly<Record<string, string>> = {
  'elk.json.edgeCoords': 'ROOT',
  'elk.json.shapeCoords': 'ROOT',
}

const OPTIONS: Readonly<Record<string, string>> = {
  'elk.algorithm': 'layered',
  'elk.direction': 'DOWN',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
  'elk.spacing.nodeNode': '26',
  'elk.layered.spacing.nodeNodeBetweenLayers': '46',
  'elk.spacing.edgeNode': '18',
  'elk.spacing.edgeEdge': '10',
  'elk.layered.spacing.edgeNodeBetweenLayers': '18',
}

export interface Arrangement {
  isNested: boolean
  isStacked: boolean
}

export async function placed(
  scene: Scene,
  elk: ELK,
  measure: Measure,
  { isNested, isStacked }: Arrangement,
): Promise<Placed> {
  const parts = await Promise.all(
    scene.programs.map((program) =>
      placedProgram(program, scene.arrows, elk, measure, isNested),
    ),
  )
  let cursor = 0
  const shifted = parts.map((part) => {
    const moved = isStacked
      ? shift(part, -part.x, cursor - part.y)
      : shift(part, cursor - part.x, -part.y)
    cursor += (isStacked ? part.height : part.width) + GAP

    return moved
  })

  const boxes = shifted.flatMap((part) => part.boxes)
  const requests = requestLines(scene.arrows, shifted, isStacked)
  const drafted = [...shifted.flatMap((part) => part.drafts), ...requests]
  const routes = await routedApart(boxes, drafted)

  return {
    boxes,
    lines: [
      ...shifted.flatMap((part) => part.lines),
      ...drafted.map((line) => rerouted(line, routes.get(line.id))),
    ],
    bands: shifted.flatMap((part) => part.bands),
    width:
      Math.max(0, ...shifted.map(rightOf)) +
      (isStacked && requests.length > 0 ? GAP / 2 : 0),
    height: Math.max(0, ...shifted.map((part) => part.y + part.height)),
  }
}

async function routedApart(
  boxes: readonly Box[],
  lines: readonly Line[],
): Promise<Map<string, Point[]>> {
  const groups = Map.groupBy(lines, (line) =>
    openAround(boxes, line)
      .map((box) => box.node.id)
      .join(' '),
  )
  const routes = await Promise.all(
    [...groups.values()].map((group) => {
      const around = openAround(boxes, group[0])

      return routed(
        outermost(
          boxes.filter(
            (box) => box.node.kind !== 'program' && !around.includes(box),
          ),
        ),
        group,
      )
    }),
  )

  return new Map(routes.flatMap((each) => [...each]))
}

function outermost(boxes: readonly Box[]): Box[] {
  return boxes.filter(
    (box) => !boxes.some((other) => other !== box && encloses(other, box)),
  )
}

function encloses(outer: Box, inner: Box): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  )
}

function openAround(boxes: readonly Box[], line: Line | undefined): Box[] {
  const ends = [line?.points[0], line?.points.at(-1)]

  return boxes.filter(
    (box) =>
      isOpen(box) && ends.some((end) => end !== undefined && holds(box, end)),
  )
}

function isOpen(box: Box): boolean {
  return box.node.kind === 'module' && box.node.isExpanded
}

function holds(box: Box, point: Point): boolean {
  return (
    point.x >= box.x &&
    point.x <= box.x + box.width &&
    point.y >= box.y &&
    point.y <= box.y + box.height
  )
}

function rerouted(line: Line, route: readonly Point[] | undefined): Line {
  const end = route?.at(-1)
  if (route === undefined || route.length < 2 || end === undefined) return line

  return {
    ...line,
    points: [...route],
    label: line.label === null ? null : { x: end.x + 2, y: end.y - 18 },
  }
}

function requestLines(
  arrows: readonly Arrow[],
  parts: readonly Part[],
  isStacked: boolean,
): Line[] {
  const placedIn = new Map(
    parts.flatMap((part) =>
      part.boxes.map((box) => [box.node.id, { box, part }] as const),
    ),
  )

  return arrows.flatMap((arrow): Line[] => {
    const asking = placedIn.get(arrow.from)
    const serving = placedIn.get(arrow.to)
    if (
      arrow.kind !== 'request' ||
      asking === undefined ||
      serving === undefined
    )
      return []
    const isLeftward = !isStacked && serving.part.x < asking.part.x
    const channel = isStacked
      ? Math.max(rightOf(asking.part), rightOf(serving.part)) + GAP / 2
      : isLeftward
        ? (rightOf(serving.part) + asking.part.x) / 2
        : (rightOf(asking.part) + serving.part.x) / 2
    const start = {
      x: isLeftward ? asking.box.x : rightOf(asking.box),
      y: bottomRowOf(asking.box),
    }
    const end = {
      x: isLeftward || isStacked ? rightOf(serving.box) : serving.box.x,
      y: bottomRowOf(serving.box),
    }

    return [
      {
        id: arrow.id,
        arrow,
        marks: null,
        points: [
          start,
          { x: channel, y: start.y },
          { x: channel, y: end.y },
          end,
        ],
        label: null,
      },
    ]
  })
}

function bottomRowOf(box: Box): number {
  return box.y + box.height - SIZE.head / 2
}

function rightOf(area: { x: number; width: number }): number {
  return area.x + area.width
}

function shift(part: Part, dx: number, dy: number): Part {
  const moved = (point: { x: number; y: number }) => ({
    x: point.x + dx,
    y: point.y + dy,
  })

  return {
    ...part,
    x: part.x + dx,
    y: part.y + dy,
    boxes: part.boxes.map((box) => ({ ...box, ...moved(box) })),
    bands: part.bands.map((band) => ({ ...band, ...moved(band) })),
    lines: part.lines.map((line) => shiftedLine(line, dx, dy)),
    drafts: part.drafts.map((line) => shiftedLine(line, dx, dy)),
  }
}

function shiftedLine(line: Line, dx: number, dy: number): Line {
  const moved = (point: { x: number; y: number }) => ({
    x: point.x + dx,
    y: point.y + dy,
  })

  return {
    ...line,
    marks:
      line.marks === null
        ? null
        : {
            ...line.marks,
            x: line.marks.x + dx,
            ys: line.marks.ys.map((y) => y + dy),
            top: line.marks.top === null ? null : line.marks.top + dy,
          },
    points: line.points.map(moved),
    label: line.label === null ? null : moved(line.label),
  }
}

type Part = Omit<Placed, 'width' | 'height'> & {
  drafts: Line[]
  x: number
  y: number
  width: number
  height: number
}

async function placedProgram(
  program: ProgramNode,
  arrows: readonly Arrow[],
  elk: ELK,
  measure: Measure,
  isNested: boolean,
): Promise<Part> {
  const sizes = new Map(sizesOf(program, measure))
  const inside = new Set(idsWithin(program))
  const own = arrows.filter(
    (arrow) => inside.has(arrow.from) && inside.has(arrow.to),
  )
  const band = new Map(
    program.children.flatMap((child) =>
      child.kind === 'module' && child.partition !== null
        ? [[child.id, child.partition] as const]
        : [],
    ),
  )
  const isAcross = (arrow: Arrow) =>
    band.has(arrow.from) && band.get(arrow.from) === band.get(arrow.to)
  const across = own.filter(isAcross)
  const down = own.filter((arrow) => !isAcross(arrow))
  const landings = new Map(
    down.flatMap((arrow) => {
      const landing = landingOf(arrow, sizes)

      return landing === undefined ? [] : [[arrow.id, landing] as const]
    }),
  )
  const exits = new Map(
    closedModules(program).flatMap((id) =>
      down.some((arrow) => arrow.from === id)
        ? [[id, exitOf(id, sizes)] as const]
        : [],
    ),
  )
  const shared = new Map(
    [
      ...landings.values(),
      ...exits.entries().map(([node, port]) => ({ node, port })),
    ].map(({ node, port }) => [port.id, { node, port }]),
  )
  const ports = Map.groupBy(shared.values(), (each) => each.node)
  const edges = down.map((arrow) => ({
    arrow,
    edge: elkEdge(
      arrow,
      exits.get(arrow.from)?.id ?? arrow.from,
      landings.get(arrow.id)?.port.id ?? arrow.to,
      measure,
    ),
  }))
  const laid = await elk.layout({
    id: 'root',
    layoutOptions: {
      ...OPTIONS,
      ...COORDINATES,
      ...(isNested
        ? { 'elk.hierarchyHandling': 'INCLUDE_CHILDREN' }
        : {
            'elk.hierarchyHandling': 'SEPARATE_CHILDREN',
            'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
          }),
    },
    children: [elkNode(program, measure, sizes, ports, isNested)],
    edges: edges.map(({ edge }) => edge),
  })
  const arrowOf = new Map(edges.map(({ arrow, edge }) => [edge.id, arrow]))
  const boxes = collected(laid, [program], sizes)
  const boxOf = new Map(boxes.map((box) => [box.node.id, box]))
  const frame = boxes[0]

  return {
    boxes,
    lines: laid.edges.flatMap((edge) =>
      lineOf(edge, arrowOf, marksOf(landings.get(edge.id), boxOf)),
    ),
    drafts: across.flatMap((arrow) => acrossLine(arrow, boxOf, sizes)),
    bands: boxes.flatMap((box) => bandsOf(box, boxes)),
    x: frame?.x ?? 0,
    y: frame?.y ?? 0,
    width: frame?.width ?? 0,
    height: frame?.height ?? 0,
  }
}

function idsWithin(node: Node): string[] {
  return [node.id, ...childrenOf(node).flatMap(idsWithin)]
}

function closedModules(node: Node): string[] {
  return node.kind === 'module' && !node.isExpanded
    ? [node.id]
    : childrenOf(node).flatMap(closedModules)
}

function exitOf(id: string, sizes: ReadonlyMap<string, Sized>): ElkPort {
  const { width, height } = sizeOf(sizes, id)

  return {
    id: `${id}|exit`,
    x: width / 2,
    y: height,
    width: 0,
    height: 0,
    layoutOptions: { 'elk.port.side': 'SOUTH' },
  }
}

function sizesOf(node: Node, measure: Measure): [string, Sized][] {
  switch (node.kind) {
    case 'program':
      return node.children.flatMap((child) => sizesOf(child, measure))
    case 'module':
      return moduleSizes(node, measure)
    case 'card':
      return cardSizes(node, measure)
  }
}

function moduleSizes(node: ModuleNode, measure: Measure): [string, Sized][] {
  if (node.isExpanded) {
    return node.children.flatMap((child) => sizesOf(child, measure))
  }
  const shown = fitted(
    node.rows,
    node.module.kind === 'file' ? node.rows.length : SIZE.maxRows,
  )
  const chips = chipsOf(node.libraries, measure)
  const metaWidth = Math.ceil(
    measure(
      `${linesOf(node.implementationLines)}${withBreaks(node.breaksInside)}`,
      'foot',
    ),
  )
  const named = [
    { label: 'types', tags: node.types },
    { label: 'needs', tags: node.needs },
  ].filter((line) => line.tags.length > 0)
  const width = clamp(
    Math.max(
      ...named.map(
        (line) =>
          SIZE.pad * 2 +
          SIZE.tagLabel +
          line.tags.reduce(
            (sum, tag) => sum + tagWidth(tag, measure) + SIZE.tagGap,
            0,
          ),
      ),
      measure(node.title, 'title') +
        SIZE.chevron +
        SIZE.pad * 2 +
        24 +
        metaWidth +
        (node.isSealed ? 14 : 0) +
        (node.module.change === null ? 0 : 14) +
        (node.guard.length === 0
          ? 0
          : measure(node.guard.join(', '), 'foot') + 28),
      (chips.at(-1)?.x ?? 0) + (chips.at(-1)?.width ?? 0) + SIZE.pad,
      ...shown.rows.map(
        (row) =>
          measure(row.text, 'row-text') +
          SIZE.pad * 2 +
          (row.kind === 'method' ? 34 : 24),
      ),
    ),
  )
  const tags = named.map((line) => tagLineOf(line, width, measure))
  const below = SIZE.head + rowsHeight(shown)
  const sized: Sized = {
    width,
    height: below + tagsHeight(tags) + chipsHeight(chips) + SIZE.pad,
    tags,
    anchors: new Map([
      ...shown.rows.flatMap((row, index) =>
        row.symbol === null || row.kind === 'method'
          ? []
          : [[row.symbol, rowMiddle(SIZE.head, index)] as const],
      ),
      ...named.flatMap((line, index) =>
        line.tags.map(
          (tag) => [tag.symbol, below + index * SIZE.chips + 11] as const,
        ),
      ),
    ]),
    rows: clipped(shown.rows, width - SIZE.pad * 2 - 24, measure),
    more: shown.more,
    hidden: new Set(
      node.rows.slice(shown.rows.length).flatMap((row) => row.symbol ?? []),
    ),
    chips,
    column: 0,
    metaWidth,
  }
  return [[node.id, sized]]
}

function cardSizes(node: CardNode, measure: Measure): [string, Sized][] {
  const shown = fitted(node.rows, SIZE.maxCardRows)
  const typed = shown.rows.filter((row) => row.type !== '')
  const column = Math.ceil(
    Math.min(
      SIZE.maxWidth / 2,
      Math.max(0, ...typed.map((row) => measure(row.text, 'row-text'))),
    ),
  )
  const width = clamp(
    Math.max(
      measure(node.title, 'title') + SIZE.badge + SIZE.pad * 2 + 8,
      ...shown.rows.map(
        (row) =>
          SIZE.pad * 2 +
          (row.type === ''
            ? measure(row.text, 'row-text')
            : column + SIZE.typeGap + measure(row.type, 'row-text')),
      ),
    ),
  )
  const sized: Sized = {
    width,
    height: SIZE.cardHead + rowsHeight(shown) + 6,
    rows: shown.rows.map((row) =>
      row.type === ''
        ? { ...row, text: clip(row.text, width - SIZE.pad * 2, measure) }
        : {
            ...row,
            text: clip(row.text, column, measure),
            type: clip(
              row.type,
              width - SIZE.pad * 2 - column - SIZE.typeGap,
              measure,
            ),
          },
    ),
    more: shown.more,
    hidden: new Set(),
    chips: [],
    tags: [],
    anchors: new Map(),
    column,
    metaWidth: 0,
  }
  return [[node.id, sized]]
}

function sizeOf(
  sizes: ReadonlyMap<string, Sized>,
  id: string,
): { width: number; height: number } {
  const sized = sizes.get(id)
  if (sized === undefined) throw new Error(`No size was worked out for ${id}`)

  return { width: sized.width, height: sized.height }
}

function partitionOf(partition: number | null): Record<string, string> {
  return partition === null
    ? { 'elk.alignment': 'TOP' }
    : {
        'elk.partitioning.partition': String(partition + 1),
        'elk.alignment': 'TOP',
      }
}

interface Landing {
  node: string
  port: ElkPort
  side: Side
  ys: number[]
}

function landingOf(
  arrow: Arrow,
  sizes: ReadonlyMap<string, Sized>,
): Landing | undefined {
  const sized = sizes.get(arrow.to)
  if (sized === undefined) return undefined
  const side = arrow.kind === 'realization' ? 'EAST' : 'WEST'
  const ys = [
    ...new Set([
      ...arrow.symbols.flatMap((symbol) => sized.anchors.get(symbol) ?? []),
      ...(arrow.symbols.some((symbol) => sized.hidden.has(symbol))
        ? [rowMiddle(SIZE.head, sized.rows.length)]
        : []),
    ]),
  ].sort((a, b) => a - b)
  const first = ys[0]
  const last = ys.at(-1)
  if (first === undefined || last === undefined) return undefined

  return {
    node: arrow.to,
    side,
    ys,
    port: {
      id: `${arrow.to}|${side}`,
      x: side === 'EAST' ? sized.width - CORNER : CORNER,
      y: 0,
      width: 0,
      height: 0,
      layoutOptions: { 'elk.port.side': 'NORTH' },
    },
  }
}

const CORNER = 10

function acrossLine(
  arrow: Arrow,
  boxes: ReadonlyMap<string, Box>,
  sizes: ReadonlyMap<string, Sized>,
): Line[] {
  const from = boxes.get(arrow.from)
  const to = boxes.get(arrow.to)
  if (from === undefined || to === undefined) return []
  const isLeft = to.x + to.width <= from.x
  const start = { x: isLeft ? from.x : from.x + from.width, y: from.y + 17 }
  const ys = (landingOf(arrow, sizes)?.ys ?? [17]).map((y) => to.y + y)
  const end = acrossEnd(to, ys, isLeft)
  const side: Side = isLeft ? 'EAST' : 'WEST'

  return [
    {
      id: arrow.id,
      arrow,
      marks: ys.length > 1 ? { x: end.x, ys, side, top: null } : null,
      points: elbow(start, end),
      label: null,
    },
  ]
}

function acrossEnd(to: Box, ys: readonly number[], isLeft: boolean): Point {
  return {
    x: isLeft ? to.x + to.width : to.x,
    y: ((ys[0] ?? to.y) + (ys.at(-1) ?? to.y)) / 2,
  }
}

function elbow(start: Point, end: Point): Point[] {
  const middle = (start.x + end.x) / 2

  return start.y === end.y
    ? [start, end]
    : [start, { x: middle, y: start.y }, { x: middle, y: end.y }, end]
}

function marksOf(
  landing: Landing | undefined,
  boxes: ReadonlyMap<string, Box>,
): Marks | null {
  const box = landing === undefined ? undefined : boxes.get(landing.node)
  if (landing === undefined || box === undefined) return null

  return {
    x: landing.side === 'EAST' ? box.x + box.width : box.x,
    ys: landing.ys.map((y) => box.y + y),
    side: landing.side,
    top: box.y,
  }
}

export function rowMiddle(top: number, index: number): number {
  return top + 14 + index * SIZE.row
}

function elkNode(
  node: Node,
  measure: Measure,
  sizes: ReadonlyMap<string, Sized>,
  ports: ReadonlyMap<string, readonly { port: ElkPort }[]>,
  isNested: boolean,
): ElkNode {
  switch (node.kind) {
    case 'program': {
      const title =
        measure(node.program.name, 'program-name') +
        measure(node.program.path, 'program-path') +
        80
      return {
        id: node.id,
        layoutOptions: {
          ...OPTIONS,
          'elk.padding': padding(
            SIZE.programHead,
            SIZE.programPad + gutterOf(node.bands, measure),
            SIZE.programPad,
          ),
          'elk.nodeSize.constraints': 'MINIMUM_SIZE',
          'elk.nodeSize.minimum': minimum(title, 120),
          ...bandedOf(node.bands, isNested),
        },
        ...banded(node, isNested, measure, sizes, ports),
      }
    }
    case 'module': {
      if (!node.isExpanded) {
        const own = (ports.get(node.id) ?? []).map((each) => each.port)

        return {
          id: node.id,
          ...sizeOf(sizes, node.id),
          ports: own,
          layoutOptions: {
            ...partitionOf(node.partition),
            ...(own.length > 0 ? { 'elk.portConstraints': 'FIXED_POS' } : {}),
          },
        }
      }
      const title =
        measure(node.title, 'title') +
        measure(
          linesOf(node.implementationLines) + withBreaks(node.breaksInside),
          'foot',
        ) +
        SIZE.chevron +
        SIZE.pad * 2 +
        28
      return {
        id: node.id,
        layoutOptions: {
          ...OPTIONS,
          ...partitionOf(node.partition),
          'elk.padding': padding(
            SIZE.head + 8,
            SIZE.pad + 2 + gutterOf(node.bands, measure),
            SIZE.pad + 2,
          ),
          'elk.nodeSize.constraints': 'MINIMUM_SIZE',
          'elk.nodeSize.minimum': minimum(title, SIZE.head + 40),
          ...bandedOf(node.bands, isNested),
        },
        ...banded(node, isNested, measure, sizes, ports),
      }
    }
    case 'card':
      return {
        id: node.id,
        ...sizeOf(sizes, node.id),
        ...(node.partition === null
          ? {}
          : { layoutOptions: partitionOf(node.partition) }),
      }
  }
}

function gutterOf(bands: readonly Band[], measure: Measure): number {
  return bands.length === 0
    ? 0
    : Math.ceil(Math.max(...bands.map((band) => measure(band.title, 'foot')))) +
        30
}

function bandedOf(
  bands: readonly Band[],
  isNested: boolean,
): Record<string, string> {
  if (bands.length === 0 || isNested) return {}

  return {
    'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
    'elk.layered.crossingMinimization.forceNodeModelOrder': 'true',
    'elk.partitioning.activate': 'true',
    'elk.separateConnectedComponents': 'false',
  }
}

function banded(
  owner: ProgramNode | ModuleNode,
  isNested: boolean,
  measure: Measure,
  sizes: ReadonlyMap<string, Sized>,
  ports: ReadonlyMap<string, readonly { port: ElkPort }[]>,
): Pick<ElkNode, 'children' | 'edges'> {
  const children = owner.children.map((child) => ({
    child,
    shape: elkNode(child, measure, sizes, ports, isNested),
  }))
  if (!isNested || owner.bands.length === 0) {
    return { children: children.map(({ shape }) => shape) }
  }
  const levelOf = partitionOfNode
  const rows = owner.bands.map((band) => ({
    id: `${owner.id}${BAND}${String(band.level)}`,
    layoutOptions: { 'elk.padding': padding(0, 0, 0) },
    children: children
      .filter(({ child }) => levelOf(child) === band.level)
      .map(({ shape }) => shape),
  }))

  return {
    children: [
      ...rows,
      ...children
        .filter(({ child }) => levelOf(child) === null)
        .map(({ shape }) => shape),
    ],
    edges: rows.slice(1).map((row, index) => ({
      id: `${row.id}${BAND}after`,
      sources: [rows[index]?.id ?? row.id],
      targets: [row.id],
    })),
  }
}

const BAND = '|band|'

function partitionOfNode(node: Node): number | null {
  return node.kind === 'program' ? null : node.partition
}

function padding(top: number, left: number, around: number): string {
  return `[top=${String(top)},left=${String(left)},bottom=${String(around)},right=${String(around)}]`
}

function minimum(width: number, height: number): string {
  return `(${String(Math.ceil(width))}, ${String(height)})`
}

function fitted(
  rows: readonly Row[],
  max: number,
): { rows: Row[]; more: number } {
  if (rows.length <= max) return { rows: [...rows], more: 0 }

  return { rows: rows.slice(0, max - 1), more: rows.length - (max - 1) }
}

function clipped(rows: readonly Row[], room: number, measure: Measure): Row[] {
  return rows.map((row) => ({ ...row, text: clip(row.text, room, measure) }))
}

function clip(text: string, room: number, measure: Measure): string {
  if (measure(text, 'row-text') <= room) return text
  let fits = 0
  for (let size = text.length; size > 0; size -= 1) {
    if (measure(`${text.slice(0, size)}…`, 'row-text') <= room) {
      fits = size
      break
    }
  }

  return `${text.slice(0, fits)}…`
}

export function tagsHeight(tags: readonly TagLine[]): number {
  return tags.length * SIZE.chips
}

function tagWidth(tag: Tag, measure: Measure): number {
  return Math.ceil(measure(tag.name, 'foot')) + 26
}

function tagLineOf(
  line: { label: string; tags: readonly Tag[] },
  width: number,
  measure: Measure,
): TagLine {
  const room = width - SIZE.pad - 22
  const chips: TagChip[] = []
  let x = SIZE.pad + SIZE.tagLabel
  for (const tag of line.tags) {
    const chipWidth = tagWidth(tag, measure)
    if (x + chipWidth > room && chips.length > 0) break
    chips.push({ tag, x, width: chipWidth })
    x += chipWidth + SIZE.tagGap
  }

  return { label: line.label, chips, rest: line.tags.length - chips.length }
}

export function chipsHeight(chips: readonly Chip[]): number {
  return chips.length === 0 ? 0 : SIZE.chips
}

function chipsOf(libraries: readonly Library[], measure: Measure): Chip[] {
  let x = SIZE.pad

  return libraries.map((library) => {
    const width =
      Math.ceil(measure(library.name, 'foot')) + (library.isConfined ? 26 : 16)
    const chip = { library, x, width }
    x += width + 6

    return chip
  })
}

export function withBreaks(count: number): string {
  return count === 0 ? '' : ` · ${brokenInside(count)}`
}

export function rowsHeight(shown: {
  rows: readonly Row[]
  more: number
}): number {
  const lines = shown.rows.length + (shown.more > 0 ? 1 : 0)

  return lines === 0 ? 0 : lines * SIZE.row + 10
}

function clamp(width: number): number {
  return Math.ceil(Math.min(SIZE.maxWidth, Math.max(SIZE.minWidth, width)))
}

function elkEdge(
  arrow: Arrow,
  source: string,
  target: string,
  measure: Measure,
): ElkExtendedEdge {
  return {
    id: arrow.id,
    sources: [source],
    targets: [target],
    labels:
      arrow.multiplicity === ''
        ? []
        : [
            {
              id: `${arrow.id}:label`,
              text: arrow.multiplicity,
              width: Math.ceil(measure(arrow.multiplicity, 'row-text')) + 6,
              height: 14,
              layoutOptions: { 'elk.edgeLabels.placement': 'HEAD' },
            },
          ],
  }
}

function collected(
  laid: ElkNode,
  nodes: readonly Node[],
  sizes: ReadonlyMap<string, Sized>,
): Box[] {
  const shapes = (laid.children ?? []).flatMap((child) =>
    child.id.includes(BAND) ? (child.children ?? []) : [child],
  )

  return nodes.flatMap((node) => {
    const shape = shapes.find((child) => child.id === node.id)
    if (shape === undefined) return []
    const { rows, more, chips, tags, anchors, column, metaWidth } =
      sizes.get(node.id) ?? unsized()

    return [
      {
        node,
        ...frameOf(shape),
        rows,
        more,
        chips,
        tags,
        anchors,
        column,
        metaWidth,
      },
      ...collected(shape, childrenOf(node), sizes),
    ]
  })
}

function frameOf(shape: ElkNode): Area {
  return {
    x: shape.x ?? 0,
    y: shape.y ?? 0,
    width: shape.width ?? 0,
    height: shape.height ?? 0,
  }
}

function unsized(): Sized {
  return {
    width: 0,
    height: 0,
    rows: [],
    more: 0,
    hidden: new Set(),
    chips: [],
    tags: [],
    anchors: new Map(),
    column: 0,
    metaWidth: 0,
  }
}

function lineOf(
  edge: ElkExtendedEdge,
  arrows: ReadonlyMap<string, Arrow>,
  marks: Marks | null,
): Line[] {
  const arrow = arrows.get(edge.id)
  const section = edge.sections?.[0]
  if (arrow === undefined || section === undefined) return []
  const label = edge.labels?.[0]

  return [
    {
      id: edge.id,
      arrow,
      marks,
      points: [
        section.startPoint,
        ...(section.bendPoints ?? []),
        section.endPoint,
      ],
      label: label === undefined ? null : { x: label.x ?? 0, y: label.y ?? 0 },
    },
  ]
}

function bandsOf(frame: Box, boxes: readonly Box[]): BandBox[] {
  const owner = frame.node
  if (owner.kind !== 'program' && owner.kind !== 'module') return []

  return owner.bands.flatMap((band) => {
    const inside = boxes.filter(
      (box) =>
        owner.children.includes(box.node) &&
        partitionOfNode(box.node) === band.level,
    )
    if (inside.length === 0) return []
    const top = Math.min(...inside.map((box) => box.y)) - 12
    const bottom = Math.max(...inside.map((box) => box.y + box.height)) + 12

    return [
      {
        owner: owner.id,
        title: band.title,
        x: frame.x + 10,
        width: frame.width - 20,
        y: top,
        height: bottom - top,
      },
    ]
  })
}

export interface Area {
  x: number
  y: number
  width: number
  height: number
}

export function loudArea(
  placement: Placed,
  faded: ReadonlySet<string>,
): Area | null {
  const isQuiet = (box: Placed['boxes'][number]) =>
    'isQuiet' in box.node && box.node.isQuiet && !faded.has(box.node.id)
  const loud = placement.boxes.filter(
    (box) => box.node.kind !== 'program' && !isQuiet(box),
  )
  if (loud.length === 0 || !placement.boxes.some(isQuiet)) return null
  const x = Math.min(...loud.map((box) => box.x))
  const y = Math.min(...loud.map((box) => box.y))
  const right = Math.max(...loud.map((box) => box.x + box.width))
  const bottom = Math.max(...loud.map((box) => box.y + box.height))

  return { x, y, width: right - x, height: bottom - y }
}
