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
  hovered: string | null
  menu: Menu | null
}

export type Action =
  | { type: 'toggle'; id: string }
  | { type: 'open'; id: string }
  | { type: 'select'; selection: Selection | null }
  | { type: 'lens'; lens: Lens; expanded: ReadonlySet<string> }
  | { type: 'hover'; id: string | null }
  | { type: 'reveal'; ids: readonly string[] }
  | { type: 'collapse' }
  | { type: 'menu'; menu: Menu }

export const START: View = {
  lens: 'map',
  expanded: new Set(),
  selection: null,
  hovered: null,
  menu: null,
}

export function reduce(view: View, action: Action): View {
  switch (action.type) {
    case 'toggle':
      return { ...view, expanded: flipped(view.expanded, action.id) }
    case 'open':
      return {
        ...view,
        expanded: new Set([...view.expanded, action.id]),
        selection: { kind: 'module', id: action.id },
        menu: null,
      }
    case 'select':
      return { ...view, selection: action.selection, menu: null }
    case 'lens':
      return {
        ...view,
        lens: action.lens,
        expanded: action.expanded,
        selection: null,
      }
    case 'hover':
      return { ...view, hovered: action.id }
    case 'reveal':
      return { ...view, expanded: new Set([...view.expanded, ...action.ids]) }
    case 'collapse':
      return { ...view, expanded: new Set() }
    case 'menu':
      return { ...view, menu: view.menu === action.menu ? null : action.menu }
  }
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

  return {
    ...START,
    lens,
    expanded: new Set(open === null || open === '' ? [] : open.split(',')),
    selection: kind === undefined || id === null ? null : { kind, id },
  }
}
