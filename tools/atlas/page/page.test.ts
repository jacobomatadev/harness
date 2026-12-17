import ELK from 'elkjs/lib/elk.bundled.js'
import { render } from 'lit-html'
import { describe, expect, it } from 'vitest'
import { drawing } from './draw.ts'
import { compared, editor, openingsOf, type Token } from './editor.ts'
import { placed, rowMiddle, SIZE, type Placed } from './layout.ts'
import {
  backend,
  code,
  dependency,
  module,
  misnamed,
  ported,
  requesting,
  rule,
  symbol,
  unshaped,
  features,
} from './sample.ts'
import { Code, LENSES, sceneOf } from './scene.ts'
import { reduce, START, type Action, type View } from './view.ts'

const measure = (text: string) => text.length * 7

async function drawn(
  view: View,
  send: (action: Action) => void = () => undefined,
): Promise<{ page: SVGSVGElement; placement: Placed }> {
  const scene = sceneOf(code, view)
  const placement = await placed(scene, new ELK(), measure, {
    isNested: false,
    isStacked: false,
  })
  const page = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  render(drawing(placement, view, send), page)

  return { page, placement }
}

function found<Value>(value: Value | null | undefined): Value {
  if (value == null) throw new Error('Not found in the drawing.')

  return value
}

function texts(root: Element, selector: string): string[] {
  return [...root.querySelectorAll(selector)].map((each) =>
    each.textContent.replace(/\s+/g, ' ').trim(),
  )
}

describe('the drawn map', () => {
  it('draws each module with what it offers, in the bands of its levels', async () => {
    const { page } = await drawn(START)

    expect(texts(page, '.box .title')).toEqual(
      expect.arrayContaining(['api', 'core', 'areas', 'catalog']),
    )
    expect(texts(page, '.band-title')).toEqual(['api', 'core', 'areas'])
    expect(texts(page, '.module .tag-text')).toContain('Member')
  })

  it('gives each program its own colour, worn by its modules and the arrows leaving them', async () => {
    const { page } = await drawn(START)
    const colourOf = (element: Element | undefined) =>
      found(element).parentElement?.getAttribute('style') ?? ''
    const program = (name: string) =>
      colourOf(
        [...page.querySelectorAll('.program')].find(
          (each) => each.querySelector('.program-name')?.textContent === name,
        ),
      )
    const box = (name: string) =>
      colourOf(
        [...page.querySelectorAll('.box')].find(
          (each) => each.querySelector('.title')?.textContent === name,
        ),
      )
    const arrows = [...page.querySelectorAll('.line')].map((line) =>
      colourOf(line),
    )

    expect(program('Backend')).not.toEqual(program('App'))
    expect(box('core')).toEqual(program('Backend'))
    expect(box('catalog')).toEqual(program('App'))
    expect(arrows.length).toBeGreaterThan(0)
    expect([program('Backend'), program('App')]).toEqual(
      expect.arrayContaining([...new Set(arrows)]),
    )
  })

  it('ends a closed module with what it needs, telling its lines in its header', async () => {
    const { page } = await drawn(START)
    const core = found(
      [...page.querySelectorAll('.box.module')].find(
        (box) => box.querySelector('.title')?.textContent === 'core',
      ),
    )

    expect(page.querySelectorAll('.implementation')).toHaveLength(0)
    expect(texts(core, '.meta')).toEqual(['6 lines'])
  })

  it('opens a closed module in one click, picks one with nothing inside, and reads the code on a second click', async () => {
    const asked: Action[] = []
    const { page } = await drawn(START, (action) => asked.push(action))
    const click = (title: string, detail: number) => {
      found(
        [...page.querySelectorAll('.box.module')].find(
          (each) => each.querySelector('.title')?.textContent === title,
        ),
      ).dispatchEvent(new MouseEvent('click', { bubbles: true, detail }))
    }
    click('core', 1)
    click('api', 1)
    click('api', 2)

    expect(asked).toEqual([
      { type: 'fold', id: 'b:src.core', folders: [] },
      { type: 'select', selection: { kind: 'module', id: 'b:src.api' } },
      { type: 'read', selection: null },
    ])
  })

  it('draws red only the arrow whose import breaks a rule', async () => {
    const { page, placement } = await drawn(START)
    const broken = placement.lines.filter((line) =>
      line.arrow.breaks.includes('b:features'),
    )

    expect(page.querySelectorAll('.line.broken')).toHaveLength(1)
    expect(broken.map((line) => [line.arrow.from, line.arrow.to])).toEqual([
      ['b:src.api', 'b:src.areas'],
    ])
  })

  it('lists the imports of an arrow while the pointer is on it', async () => {
    const view = reduce(START, { type: 'hover', id: 'b:src.api→b:src.areas' })
    const { page } = await drawn(view)

    expect(texts(page, '.popover-import .where')).toEqual(['x.py:1'])
  })
})

describe('the code beside it', () => {
  it('opens a symbol at the lines of its definition', () => {
    const located = new Code({
      programs: [
        {
          ...backend,
          symbols: [
            symbol('b:src.core.member:lend', 'function', {
              source: {
                path: 'backend/src/core/member.py',
                line: 7,
                text: 'def lend(\n    copy,\n): ...',
              },
            }),
          ],
        },
      ],
      base: null,
      since: null,
    })

    expect(
      openingsOf(located, { kind: 'symbol', id: 'b:src.core.member:lend' }, []),
    ).toEqual([
      {
        path: 'backend/src/core/member.py',
        lines: [7, 8, 9],
        symbol: 'lend',
        find: '',
      },
    ])
  })

  it('opens an arrow to a port where it is plugged in', () => {
    const arrows = sceneOf(ported, START).arrows

    expect(
      openingsOf(
        ported,
        { kind: 'arrow', id: 'b:src.infra→b:src.api' },
        arrows,
      ),
    ).toEqual([{ path: 'main.py', lines: [3], symbol: '', find: '' }])
  })

  it('opens a rule in the file it is written in, then each file whose imports break it', () => {
    const broken = new Code({
      programs: [
        {
          ...backend,
          rules: [
            {
              ...rule('b:features', ['b:src.areas'], false),
              violations: [
                [{ path: 'backend/src/api/books.py', line: 4, text: '' }],
              ],
            },
          ],
        },
      ],
      base: null,
      since: null,
    })

    expect(openingsOf(broken, { kind: 'rule', id: 'b:features' }, [])).toEqual([
      {
        path: 'backend/pyproject.toml',
        lines: [],
        symbol: 'b:features',
        find: 'b:features',
      },
      { path: 'backend/src/api/books.py', lines: [4], symbol: '', find: '' },
    ])
  })

  it('shows the file in a tab under its path, marks the rule where it is named and closes', () => {
    const closed: string[] = []
    const edited: [string, number][] = []
    const token = (content: string): Token[] => [
      { content, color: '#bbbebf', isItalic: false },
    ]
    const panel = document.createElement('aside')
    render(
      editor(
        [
          {
            path: 'backend/pyproject.toml',
            lines: [],
            symbol: 'features',
            find: 'features',
          },
        ],
        0,
        () => ({
          state: 'read',
          lines: compared(null, {
            text: '[tool.importlinter]\nname = "features"',
            tokens: [token('[tool.importlinter]'), token('name = "features"')],
          }),
        }),
        {
          activate: () => undefined,
          close: () => closed.push('closed'),
          edit: (path, line) => edited.push([path, line]),
        },
      ),
      panel,
    )

    expect(texts(panel, '.tab-name')).toEqual(['pyproject.toml'])
    expect(texts(panel, '.crumb')).toEqual([
      'backend',
      'pyproject.toml',
      'features',
    ])
    expect(texts(panel, '.code-line.marked .line-number')).toEqual(['2'])
    panel.querySelector<HTMLButtonElement>('.edit')?.click()
    expect(edited).toEqual([['backend/pyproject.toml', 2]])
    panel.querySelector<HTMLButtonElement>('.tab-close')?.click()
    expect(closed).toEqual(['closed'])
  })

  it('shows what the copy changed against the base, numbering only the lines it keeps', () => {
    const edited: [string, number][] = []
    const version = (text: string) => ({
      text,
      tokens: text
        .split('\n')
        .map((content) => [{ content, color: '#bbbebf', isItalic: false }]),
    })
    const panel = document.createElement('aside')
    render(
      editor(
        [
          {
            path: 'backend/src/core/member.py',
            lines: [],
            symbol: '',
            find: '',
          },
        ],
        0,
        () => ({
          state: 'read',
          lines: compared(
            version('def lend(copy):\n    copy.out()\n'),
            version(
              'def lend(copy, days):\n    copy.out()\n    copy.due(days)\n',
            ),
          ),
        }),
        {
          activate: () => undefined,
          close: () => undefined,
          edit: (path, line) => edited.push([path, line]),
        },
      ),
      panel,
    )
    const lines = [...panel.querySelectorAll('.code-line')].map((each) => [
      each.className.replace(/\s+/g, ' ').trim(),
      texts(each, '.line-number')[0],
      texts(each, '.line-text')[0],
    ])

    expect(lines).toEqual([
      ['code-line is-removed', '', 'def lend(copy):'],
      ['code-line is-added', '1', 'def lend(copy, days):'],
      ['code-line', '2', 'copy.out()'],
      ['code-line is-added', '3', 'copy.due(days)'],
      ['code-line', '4', ''],
    ])
    panel.querySelector<HTMLButtonElement>('.edit')?.click()
    expect(edited).toEqual([['backend/src/core/member.py', 1]])
  })

  it('shows a file the base lacks as added whole', () => {
    expect(
      compared(
        { text: '', tokens: [] },
        { text: 'a\nb', tokens: [[], []] },
      ).map((line) => [line.number, line.change]),
    ).toEqual([
      [1, 'added'],
      [2, 'added'],
    ])
  })
})

describe('an arrow into a closed module', () => {
  it('lands on the row it uses from the left, and on the port it implements from the right', async () => {
    const placement = await placed(sceneOf(ported, START), new ELK(), measure, {
      isNested: false,
      isStacked: false,
    })
    const core = found(
      placement.boxes.find((box) => box.node.id === 'b:src.core'),
    )
    const anchor = (id: string) => core.y + found(core.anchors.get(id))
    const marks = (from: string) =>
      found(
        found(
          placement.lines.find(
            (line) =>
              line.arrow.from === from && line.arrow.to === 'b:src.core',
          ),
        ).marks,
      )

    expect(marks('b:src.api').x).toBeCloseTo(core.x)
    expect(marks('b:src.api').ys).toEqual([anchor('b:src.core.member:Member')])
    expect(marks('b:src.infra').x).toBeCloseTo(core.x + core.width)
    expect(marks('b:src.infra').ys).toEqual([
      anchor('b:src.core.member:Repository'),
    ])
  })

  it('lands on the line of the rest when what it uses is not shown', async () => {
    const offered = Array.from(
      { length: 8 },
      (_, index) => `b:src.core.member:Part${String(index)}`,
    )
    const crowded = new Code({
      programs: [
        {
          ...backend,
          modules: [
            ...backend.modules.map((each) =>
              each.id === 'b:src.core' ? { ...each, interface: offered } : each,
            ),
            module('b:src.main', 'b:src', { kind: 'file' }),
          ],
          symbols: [
            ...backend.symbols,
            ...offered.map((id) => symbol(id, 'class')),
          ],
          dependencies: [
            ...backend.dependencies.map((each) =>
              each.source === 'b:src.api' && each.target === 'b:src.core'
                ? { ...each, symbols: [offered[7] ?? ''] }
                : each,
            ),
            dependency('b:src.main', 'b:src.api'),
          ],
        },
      ],
      base: null,
      since: null,
    })
    const placement = await placed(
      sceneOf(crowded, START),
      new ELK(),
      measure,
      {
        isNested: false,
        isStacked: false,
      },
    )
    const core = placement.boxes.find((box) => box.node.id === 'b:src.core')
    const marks = placement.lines.find(
      (line) =>
        line.arrow.from === 'b:src.api' && line.arrow.to === 'b:src.core',
    )?.marks

    expect(core?.more).toBeGreaterThan(0)
    expect(marks?.ys).toEqual([
      (core?.y ?? NaN) + rowMiddle(SIZE.head, core?.rows.length ?? NaN),
    ])
  })
})

describe('the arrows of a module', () => {
  it('leave together by the middle of its foot, and land together by the corner of their side', async () => {
    const [program] = ported.programs
    const shared = new Code({
      programs:
        program === undefined
          ? []
          : [
              {
                ...program,
                modules: [
                  ...program.modules,
                  module('b:src.jobs', 'b:src', { level: 0 }),
                ],
                dependencies: [
                  ...program.dependencies,
                  dependency('b:src.main', 'b:src.jobs'),
                  dependency(
                    'b:src.jobs',
                    'b:src.core',
                    [],
                    ['b:src.core.member:Member'],
                  ),
                ],
              },
            ],
      base: null,
      since: null,
    })
    const placement = await placed(sceneOf(shared, START), new ELK(), measure, {
      isNested: false,
      isStacked: false,
    })
    const api = placement.boxes.find((each) => each.node.id === 'b:src.api')
    const foot = {
      x: (api?.x ?? NaN) + (api?.width ?? NaN) / 2,
      y: (api?.y ?? NaN) + (api?.height ?? NaN),
    }
    const leaving = placement.lines
      .filter(
        (line) =>
          line.arrow.from === 'b:src.api' &&
          ['b:src.core', 'b:src.areas'].includes(line.arrow.to),
      )
      .map((line) => line.points[0])
    const landing = placement.lines
      .filter(
        (line) =>
          line.arrow.to === 'b:src.core' && line.arrow.kind !== 'realization',
      )
      .map((line) => line.points.at(-1))

    expect(leaving).toEqual([foot, foot])
    expect(landing).toHaveLength(2)
    expect(landing[0]).toEqual(landing[1])
  })
})

describe('a library drawn', () => {
  it('is a tag inside its module, with a lock when a rule keeps it there', async () => {
    const placement = await placed(sceneOf(ported, START), new ELK(), measure, {
      isNested: false,
      isStacked: false,
    })
    const page = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    render(
      drawing(placement, START, () => undefined),
      page,
    )

    expect(texts(page, '.chip.confined text')).toEqual(['pydantic'])
    expect(page.querySelectorAll('.chip.confined .lock-body')).toHaveLength(1)
  })
})

describe('an arrow that uses several rows', () => {
  it('is one line that splits at the edge into a mark per row it uses', async () => {
    const offered = ['Part0', 'Part1', 'Part2'].map(
      (name) => `b:src.core.member:${name}`,
    )
    const several = new Code({
      programs: [
        {
          ...backend,
          modules: [
            ...backend.modules.map((each) =>
              each.id === 'b:src.core' ? { ...each, interface: offered } : each,
            ),
            module('b:src.main', 'b:src', { kind: 'file' }),
          ],
          symbols: [
            ...backend.symbols,
            ...offered.map((id) => symbol(id, 'class')),
          ],
          dependencies: [
            ...backend.dependencies.map((each) =>
              each.source === 'b:src.api' && each.target === 'b:src.core'
                ? { ...each, symbols: [offered[0] ?? '', offered[2] ?? ''] }
                : each,
            ),
            dependency('b:src.main', 'b:src.api'),
          ],
        },
      ],
      base: null,
      since: null,
    })
    const placement = await placed(
      sceneOf(several, START),
      new ELK(),
      measure,
      {
        isNested: false,
        isStacked: false,
      },
    )
    const core = found(
      placement.boxes.find((box) => box.node.id === 'b:src.core'),
    )
    const lines = placement.lines.filter(
      (line) =>
        line.arrow.from === 'b:src.api' && line.arrow.to === 'b:src.core',
    )
    const marks = found(found(lines[0]).marks)

    expect(lines).toHaveLength(1)
    expect(marks.x).toBeCloseTo(core.x)
    expect(marks.ys).toEqual([
      core.y + rowMiddle(SIZE.head, 0),
      core.y + rowMiddle(SIZE.head, 2),
    ])
  })
})

describe('the rules drawn on the map', () => {
  async function drawnPorted(view: View): Promise<SVGSVGElement> {
    const placement = await placed(sceneOf(ported, view), new ELK(), measure, {
      isNested: false,
      isStacked: false,
    })
    const page = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    render(
      drawing(placement, view, () => undefined),
      page,
    )

    return page
  }

  it('shows the wall, the guard and the seal at rest, with no red', async () => {
    const page = await drawnPorted(START)

    expect(page.querySelectorAll('.wall')).toHaveLength(1)
    expect(texts(page, '.guard')).toEqual(['core'])
    expect(page.querySelectorAll('.seal')).toHaveLength(1)
    expect(page.querySelectorAll('.refused')).toHaveLength(0)
  })

  it('paints red what the module under the pointer may not import', async () => {
    const page = await drawnPorted({ ...START, hovered: 'b:src.api' })

    expect(texts(page, '.refusal').sort()).toEqual(['only core', '| same band'])
  })
})

describe('a closed module', () => {
  it('shows its operations with their kind, then its types and what it needs, a port in italics', async () => {
    const placement = await placed(sceneOf(ported, START), new ELK(), measure, {
      isNested: false,
      isStacked: false,
    })
    const page = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    render(
      drawing(placement, START, () => undefined),
      page,
    )
    const core = [...page.querySelectorAll('.box.module')].find(
      (box) => box.querySelector('.title')?.textContent === 'core',
    )

    expect(
      core === undefined ? [] : texts(core, '.row .row-badge-letter'),
    ).toEqual(['C'])
    expect(
      core === undefined ? [] : texts(core, '.tag .row-badge-letter'),
    ).toEqual(['M', 'P'])
    expect(core === undefined ? [] : texts(core, '.tag-text.abstract')).toEqual(
      ['Repository'],
    )
    expect(core === undefined ? [] : texts(core, '.row-text.method')).toEqual([
      '.get(user_id, date)',
      '.lend(user_id, date, copy)',
    ])
  })
})

describe('a file', () => {
  it('shows every operation it offers, where a folder shows the first ones and counts the rest', async () => {
    const operations = Array.from({ length: 8 }, (_, index) =>
      symbol(`b:src.store:read_${String(index)}`, 'function'),
    )
    const offered = { interface: operations.map((each) => each.id) }
    const wide = new Code({
      programs: [
        {
          ...backend,
          modules: [
            ...backend.modules,
            module('b:src.store', 'b:src', { kind: 'file', ...offered }),
            module('b:src.wide', 'b:src', offered),
          ],
          symbols: [...backend.symbols, ...operations],
        },
      ],
      base: null,
      since: null,
    })
    const placement = await placed(sceneOf(wide, START), new ELK(), measure, {
      isNested: false,
      isStacked: false,
    })
    const page = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    render(
      drawing(placement, START, () => undefined),
      page,
    )
    const shown = (name: string) => {
      const box = [...page.querySelectorAll('.box.module')].find(
        (each) => each.querySelector('.title')?.textContent === name,
      )

      return box === undefined
        ? []
        : [texts(box, '.row-text').length, ...texts(box, '.more')]
    }

    expect(shown('store')).toEqual([8])
    expect(shown('wide')).toEqual([5, 'and 3 more'])
  })
})

describe('a band', () => {
  it('lays its neighbours side by side, the driven one on the right, joined by a level arrow', async () => {
    const placement = await placed(sceneOf(ported, START), new ELK(), measure, {
      isNested: false,
      isStacked: false,
    })
    const box = (id: string) =>
      found(placement.boxes.find((each) => each.node.id === id))
    const api = box('b:src.api')
    const infra = box('b:src.infra')
    const across = found(
      placement.lines.find(
        (line) =>
          line.arrow.from === 'b:src.infra' && line.arrow.to === 'b:src.api',
      ),
    )

    expect(infra.y).toBeCloseTo(api.y, 0)
    expect(infra.x).toBeGreaterThan(api.x + api.width)
    expect(found(across.points.at(-1)).x).toBeCloseTo(api.x + api.width)
  })
})

describe('the data model drawn', () => {
  it('lays out its models inside their modules, in code with layers', async () => {
    const view = reduce(START, {
      type: 'lens',
      lens: 'model',
      expanded: LENSES.model.opens(code),
    })
    const placement = await placed(sceneOf(code, view), new ELK(), measure, {
      isNested: LENSES.model.hasNestedModules,
      isStacked: false,
    })

    expect(placement.boxes.some((box) => box.node.kind === 'card')).toBe(true)
  })

  it('stacks the levels of an opened module, the one that depends on top, walled where siblings may not meet', async () => {
    const view = reduce(START, {
      type: 'lens',
      lens: 'model',
      expanded: LENSES.model.opens(unshaped),
    })
    const placement = await placed(
      sceneOf(unshaped, view),
      new ELK(),
      measure,
      { isNested: LENSES.model.hasNestedModules, isStacked: false },
    )
    const page = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    render(
      drawing(placement, view, () => undefined),
      page,
    )
    const box = (id: string) =>
      found(placement.boxes.find((each) => each.node.id === id))
    const loans = box('b:src.areas.loans')
    const books = box('b:src.areas.books')
    const purpose = box('b:src.areas.purpose')

    expect(loans.y).toBeCloseTo(books.y, 0)
    expect(purpose.y).toBeGreaterThan(
      Math.max(loans.y + loans.height, books.y + books.height),
    )
    expect(texts(page, '.band-title')).toEqual([
      'areas',
      'books · loans',
      'purpose',
    ])
    expect(page.querySelectorAll('.wall')).toHaveLength(1)
    expect(
      placement.lines.map((line) => [line.arrow.from, line.arrow.to]),
    ).toContainEqual([
      'b:src.areas.books:Policy',
      'b:src.areas.purpose:Priority',
    ])
  })
})

describe('a rule of the model', () => {
  async function drawnModel(
    shown: Code,
    send: (action: Action) => void = () => undefined,
  ): Promise<SVGSVGElement> {
    const view = reduce(START, {
      type: 'lens',
      lens: 'model',
      expanded: LENSES.model.opens(shown),
    })
    const placement = await placed(sceneOf(shown, view), new ELK(), measure, {
      isNested: LENSES.model.hasNestedModules,
      isStacked: false,
    })
    const page = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    render(drawing(placement, view, send), page)

    return page
  }

  it('draws nothing while it is kept', async () => {
    const page = await drawnModel(features)

    expect(page.querySelectorAll('.rule-dot')).toHaveLength(0)
  })

  it('puts one red dot on the card it breaks and one on the row of the member it names, saying the rule in one line', async () => {
    const page = await drawnModel(misnamed)
    const user = [...page.querySelectorAll('.card')].find(
      (card) => card.querySelector('.title')?.textContent === 'User',
    )

    expect(user?.querySelectorAll('.rule-dot')).toHaveLength(2)
    expect(user?.querySelector('.row .rule-dot')).not.toBeNull()
    expect(texts(page, '.rule-dot title')).toEqual([
      'Held models are named',
      'Held models are named',
    ])
  })

  it('reads the rule when its dot is clicked', async () => {
    const sent: Action[] = []
    const page = await drawnModel(misnamed, (action) => sent.push(action))

    page
      .querySelector('.rule-dot')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }))

    expect(sent).toContainEqual({
      type: 'read',
      selection: { kind: 'rule', id: 'b:names' },
    })
  })
})

describe('a request drawn', () => {
  it('leaves the module that asks by its side, low, and lands on the side of the one that serves', async () => {
    const placement = await placed(
      sceneOf(requesting, START),
      new ELK(),
      measure,
      { isNested: false, isStacked: false },
    )
    const box = (id: string) =>
      found(placement.boxes.find((each) => each.node.id === id))
    const asking = box('a:src/shelf')
    const serving = box('b:src.api')
    const { points } = found(
      placement.lines.find((line) => line.arrow.kind === 'request'),
    )

    expect(points.at(0)).toEqual({
      x: asking.x,
      y: asking.y + asking.height - SIZE.head / 2,
    })
    expect(points.at(-1)).toEqual({
      x: serving.x + serving.width,
      y: serving.y + serving.height - SIZE.head / 2,
    })
  })
})

describe('every arrow drawn', () => {
  const views: [string, Code, View][] = [
    ['the map', code, START],
    ['a request past a neighbour', requesting, START],
    [
      'a request past opened neighbours',
      requesting,
      { ...START, expanded: new Set(['b:src.core', 'b:src.areas']) },
    ],
    ['an opened module', code, { ...START, expanded: new Set(['b:src.core']) }],
    [
      'the data model',
      features,
      reduce(START, {
        type: 'lens',
        lens: 'model',
        expanded: LENSES.model.opens(features),
      }),
    ],
  ]

  it.each(views)(
    'runs at right angles around every box it does not join, in %s',
    async (_, source, view) => {
      const placement = await placed(
        sceneOf(source, view),
        new ELK(),
        measure,
        {
          isNested: LENSES[view.lens].hasNestedModules,
          isStacked: false,
        },
      )
      const segments = segmentsOf(placement)
      const crossing = crossingsOf(placement)

      expect(segments.length).toBeGreaterThan(0)
      expect(
        segments.filter(
          ({ start, end }) => start.x !== end.x && start.y !== end.y,
        ),
      ).toEqual([])
      expect(crossing).toEqual([])
    },
  )
})

describe('a card drawn', () => {
  it('lines up the types of its fields in a column of their own', async () => {
    const view = {
      ...START,
      expanded: new Set(['b:src.core', 'b:src.core.user']),
    }
    const placement = await placed(
      sceneOf(features, view),
      new ELK(),
      measure,
      {
        isNested: false,
        isStacked: false,
      },
    )
    const page = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    render(
      drawing(placement, view, () => undefined),
      page,
    )
    const user = found(
      [...page.querySelectorAll('.box.card')].find(
        (box) => box.querySelector('.title')?.textContent === 'User',
      ),
    )
    const xs = [...user.querySelectorAll('.row-type')].map((each) =>
      each.getAttribute('x'),
    )

    expect(texts(user, '.row-type')).toEqual(['str', 'Priorities | None'])
    expect(new Set(xs).size).toBe(1)
    expect(user.querySelectorAll('.mark')).toHaveLength(0)
  })
})

function segmentsOf(placement: Placed) {
  return placement.lines.flatMap((line) =>
    line.points.slice(1).map((end, index) => ({
      line,
      start: line.points[index] ?? end,
      end,
    })),
  )
}

function crossingsOf(placement: Placed): string[] {
  const boxOf = (id: string) =>
    placement.boxes.find((each) => each.node.id === id)
  const encloses = (outer: Placed['boxes'][number], id: string) => {
    const inner = boxOf(id)

    return (
      inner !== undefined &&
      inner.x >= outer.x &&
      inner.y >= outer.y &&
      inner.x + inner.width <= outer.x + outer.width &&
      inner.y + inner.height <= outer.y + outer.height
    )
  }

  return segmentsOf(placement).flatMap(({ line, start, end }) =>
    placement.boxes
      .filter(
        (box) =>
          box.node.kind !== 'program' &&
          !encloses(box, line.arrow.from) &&
          !encloses(box, line.arrow.to) &&
          Math.max(start.x, end.x) > box.x &&
          Math.min(start.x, end.x) < box.x + box.width &&
          Math.max(start.y, end.y) > box.y &&
          Math.min(start.y, end.y) < box.y + box.height,
      )
      .map((box) => `${line.id} through ${box.node.id}`),
  )
}
