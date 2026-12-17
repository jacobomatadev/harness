import { describe, expect, it } from 'vitest'
import { fromHash, LENS_NAMES, reduce, START, toHash } from './view.ts'

describe('the view', () => {
  it('looks at the map, the data model or what the map changes, and nothing else', () => {
    expect(LENS_NAMES).toEqual(['map', 'model', 'changes'])
    expect(fromHash('#lens=tests').lens).toBe('map')
  })

  it('opens a module and closes it again', () => {
    const open = reduce(START, { type: 'toggle', id: 'core' })

    expect([...open.expanded]).toEqual(['core'])
    expect([...reduce(open, { type: 'toggle', id: 'core' }).expanded]).toEqual(
      [],
    )
  })

  it('closes at once all that is open', () => {
    const open = reduce(START, { type: 'reveal', ids: ['api', 'core'] })

    expect([...reduce(open, { type: 'collapse' }).expanded]).toEqual([])
  })

  it('forgets the selection when the lens changes', () => {
    const selected = reduce(START, {
      type: 'select',
      selection: { kind: 'module', id: 'core' },
    })

    expect(
      reduce(selected, { type: 'lens', lens: 'model', expanded: new Set() })
        .selection,
    ).toBeNull()
  })

  it('keeps what is open and selected in the address, to share or open it again', () => {
    const view = reduce(reduce(START, { type: 'toggle', id: 'b:src.core' }), {
      type: 'select',
      selection: { kind: 'symbol', id: 'b:src.core.member:Member' },
    })

    expect(fromHash(`#${toHash(view)}`)).toEqual(view)
  })

  it('opens a module down to its files, and closes it alone, keeping it picked', () => {
    const opened = reduce(START, {
      type: 'fold',
      id: 'areas',
      folders: ['areas.books', 'areas.books.shelf'],
    })
    const closed = reduce(opened, { type: 'fold', id: 'areas', folders: [] })

    expect([...opened.expanded]).toEqual([
      'areas',
      'areas.books',
      'areas.books.shelf',
    ])
    expect([...closed.expanded]).toEqual(['areas.books', 'areas.books.shelf'])
    expect(closed.selection).toEqual({ kind: 'module', id: 'areas' })
  })

  it('opens a module in one click, and shows its code only on a second', () => {
    const opened = reduce(START, { type: 'fold', id: 'core', folders: [] })
    const read = reduce(opened, { type: 'read', selection: null })
    const next = reduce(read, {
      type: 'select',
      selection: { kind: 'module', id: 'api' },
    })

    expect([...opened.expanded]).toEqual(['core'])
    expect([opened.isReading, read.isReading, next.isReading]).toEqual([
      false,
      true,
      true,
    ])
    expect(read.selection).toEqual({ kind: 'module', id: 'core' })
    expect(fromHash(`#${toHash(next)}`)).toEqual({ ...next, isReading: false })
    expect(reduce(next, { type: 'select', selection: null }).isReading).toBe(
      false,
    )
  })

  it('opens the legend or the rules over the map only when asked, and a click on the map closes them', () => {
    const legend = reduce(START, { type: 'menu', menu: 'legend' })
    const selected = reduce(legend, {
      type: 'select',
      selection: { kind: 'module', id: 'core' },
    })

    expect([START.menu, legend.menu, selected.menu]).toEqual([
      null,
      'legend',
      null,
    ])
    expect(reduce(legend, { type: 'menu', menu: 'legend' }).menu).toBeNull()
    expect(reduce(selected, { type: 'menu', menu: 'rules' }).selection).toEqual(
      { kind: 'module', id: 'core' },
    )
  })
})
