export const LENS_NAMES = ['map', 'model', 'changes'] as const

export type Lens = (typeof LENS_NAMES)[number]

export const TABS: readonly Lens[] = ['map', 'model']

const SELECTABLE = ['module', 'symbol', 'arrow', 'rule'] as const

export interface Selection {
  kind: (typeof SELECTABLE)[number]
  id: string
}

export type Menu = 'legend' | 'rules'

export interface View {
  lens: Lens
  expanded: ReadonlySet<string>
  selection: Selection | null
  isReading: boolean
  hovered: string | null
  menu: Menu | null
}

export type Action =
  | { type: 'toggle'; id: string }
  | { type: 'fold'; id: string; folders: readonly string[] }
  | { type: 'select'; selection: Selection | null }
  | { type: 'read'; selection: Selection | null }
  | { type: 'lens'; lens: Lens; expanded: ReadonlySet<string> }
  | { type: 'hover'; id: string | null }
  | { type: 'reveal'; ids: readonly string[] }
  | { type: 'collapse' }
  | { type: 'menu'; menu: Menu }

export const START: View = {
  lens: 'map',
  expanded: new Set(),
  selection: null,
  isReading: false,
  hovered: null,
  menu: null,
}

export function reduce(view: View, action: Action): View {
  switch (action.type) {
    case 'toggle':
      return { ...view, expanded: flipped(view.expanded, action.id) }
    case 'fold':
      return {
        ...picked(view, { kind: 'module', id: action.id }, view.isReading),
        expanded: folded(view.expanded, action.id, action.folders),
      }
    case 'select':
      return picked(view, action.selection, view.isReading)
    case 'read':
      return read(view, action.selection)
    case 'lens':
      return {
        ...picked(view, null, false),
        lens: action.lens,
        expanded: action.expanded,
      }
    case 'hover':
      return { ...view, hovered: action.id }
    case 'reveal':
      return { ...view, expanded: new Set([...view.expanded, ...action.ids]) }
    case 'collapse':
      return { ...view, expanded: new Set() }
    case 'menu':
      return { ...view, menu: switched(view.menu, action.menu) }
  }
}

function picked(
  view: View,
  selection: Selection | null,
  isReading: boolean,
): View {
  return {
    ...view,
    selection,
    isReading: isReading && selection !== null,
    menu: null,
  }
}

function read(view: View, selection: Selection | null): View {
  return picked(view, selection ?? view.selection, true)
}

function switched(open: Menu | null, asked: Menu): Menu | null {
  return open === asked ? null : asked
}

function folded(
  ids: ReadonlySet<string>,
  id: string,
  folders: readonly string[],
): Set<string> {
  return ids.has(id) ? flipped(ids, id) : new Set([...ids, id, ...folders])
}

function flipped(ids: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(ids)
  if (!next.delete(id)) next.add(id)

  return next
}

export function isSelected(
  view: View,
  kind: Selection['kind'],
  id: string,
): boolean {
  return view.selection?.kind === kind && view.selection.id === id
}

export function toHash(view: View): string {
  const parameters = new URLSearchParams()
  if (view.lens !== 'map') parameters.set('lens', view.lens)
  if (view.expanded.size > 0)
    parameters.set('open', [...view.expanded].sort().join(','))
  if (view.selection !== null)
    parameters.set(view.selection.kind, view.selection.id)

  return parameters.toString()
}

export function fromHash(hash: string): View {
  const parameters = new URLSearchParams(hash.replace(/^#/, ''))
  const lens =
    LENS_NAMES.find((each) => each === parameters.get('lens')) ?? 'map'
  const open = parameters.get('open')
  const kind = SELECTABLE.find((each) => parameters.has(each))
  const id = kind === undefined ? null : parameters.get(kind)
  const selection = kind === undefined || id === null ? null : { kind, id }

  return {
    ...picked(START, selection, false),
    lens,
    expanded: new Set(open === null || open === '' ? [] : open.split(',')),
  }
}
