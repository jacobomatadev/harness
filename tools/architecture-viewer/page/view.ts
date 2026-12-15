export const LENS_NAMES = ['map', 'model', 'changes'] as const

export type Lens = (typeof LENS_NAMES)[number]

export const TABS: readonly Lens[] = ['map', 'model']

const SELECTABLE = ['module', 'symbol', 'arrow', 'rule'] as const

export interface Selection {
  kind: (typeof SELECTABLE)[number]
  id: string
}

export type Aside = 'legend' | 'rules'

export interface View {
  lens: Lens
  expanded: ReadonlySet<string>
  selection: Selection | null
  hovered: string | null
  aside: Aside | null
}

export type Action =
  | { type: 'toggle'; id: string }
  | { type: 'select'; selection: Selection | null }
  | { type: 'lens'; lens: Lens; expanded: ReadonlySet<string> }
  | { type: 'hover'; id: string | null }
  | { type: 'reveal'; ids: readonly string[] }
  | { type: 'collapse' }
  | { type: 'aside'; aside: Aside }

export const START: View = {
  lens: 'map',
  expanded: new Set(),
  selection: null,
  hovered: null,
  aside: null,
}

export function reduce(view: View, action: Action): View {
  switch (action.type) {
    case 'toggle': {
      const expanded = new Set(view.expanded)
      if (!expanded.delete(action.id)) expanded.add(action.id)

      return { ...view, expanded }
    }
    case 'select':
      return { ...view, selection: action.selection, aside: null }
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
    case 'aside':
      return {
        ...view,
        aside: view.aside === action.aside ? null : action.aside,
        selection: null,
      }
  }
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
