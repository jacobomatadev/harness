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

  it('opens the legend or the rules beside the map only when asked, and a selection takes their place', () => {
    const legend = reduce(START, { type: 'aside', aside: 'legend' })
    const selected = reduce(legend, {
      type: 'select',
      selection: { kind: 'module', id: 'core' },
    })

    expect([START.aside, legend.aside, selected.aside]).toEqual([
      null,
      'legend',
      null,
    ])
    expect(reduce(legend, { type: 'aside', aside: 'legend' }).aside).toBeNull()
  })
})
