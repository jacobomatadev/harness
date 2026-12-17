import { describe, expect, it } from 'vitest'
import {
  app,
  backend,
  code,
  module,
  misnamed,
  ported,
  requesting,
  unshaped,
  features,
} from './sample.ts'
import { Code, LENSES, sceneOf, type Node, type Scene } from './scene.ts'
import { shortType } from './words.ts'
import { reduce, START, type View } from './view.ts'

function nodes(scene: Scene): Node[] {
  const all: Node[] = []
  const visit = (node: Node): void => {
    all.push(node)
    if (node.kind === 'program' || node.kind === 'module')
      node.children.forEach(visit)
  }
  scene.programs.forEach(visit)

  return all
}

function ids(scene: Scene): string[] {
  return nodes(scene).map((node) => node.id)
}

function opened(...open: string[]): View {
  return { ...START, expanded: new Set(open) }
}

function arrows(scene: Scene): string[][] {
  return scene.arrows.map((arrow) => [arrow.from, arrow.to, ...arrow.breaks])
}

describe('the map', () => {
  it('tells each module the folders inside it, so one click opens it down to its files', () => {
    const nested = new Code({
      programs: [
        {
          ...backend,
          modules: [
            module('b:src', null),
            module('b:src.areas', 'b:src'),
            module('b:src.areas.books', 'b:src.areas'),
            module('b:src.areas.books.shelf', 'b:src.areas.books', {
              kind: 'file',
            }),
            module('b:src.areas.loans', 'b:src.areas', { kind: 'file' }),
          ],
          symbols: [],
          dependencies: [],
          relations: [],
          rules: [],
        },
      ],
      base: null,
      since: null,
    })
    const areas = nodes(sceneOf(nested, START)).find(
      (node) => node.id === 'b:src.areas',
    )

    expect(areas?.kind === 'module' && areas.folders).toEqual([
      'b:src.areas.books',
    ])
  })

  it('starts with each program and its modules, without the root package', () => {
    expect(ids(sceneOf(code, START))).toEqual([
      'backend',
      'b:src.api',
      'b:src.core',
      'b:src.areas',
      'app',
      'a:src/catalog',
    ])
  })

  it('places each module in the level of the layers contract', () => {
    const scene = sceneOf(code, START)
    const backendNode = scene.programs[0]

    expect(backendNode?.bands.map((band) => band.title)).toEqual([
      'api',
      'core',
      'areas',
    ])
  })

  it('draws an arrow between the modules on screen, naming the rule it breaks', () => {
    expect(arrows(sceneOf(code, START))).toEqual([
      ['b:src.api', 'b:src.core'],
      ['b:src.api', 'b:src.areas', 'b:features'],
      ['b:src.core', 'b:src.areas'],
    ])
  })

  it('shows inside an opened file a card per class and one for its public functions', () => {
    const scene = sceneOf(code, opened('b:src.core', 'b:src.core.member'))
    const members = nodes(scene).find(
      (node) => node.id === 'b:src.core.member#members',
    )

    expect(ids(scene)).toContain('b:src.core.member:Member')
    expect(ids(scene)).toContain('b:src.core.member:Members')
    expect(
      members?.kind === 'card' && members.rows.map((row) => row.text),
    ).toEqual(['lend()'])
  })

  it('opens at once every folder, leaving each file as one box', () => {
    const folders = code.folders()
    const shown = ids(sceneOf(code, opened(...folders)))

    expect(folders).toEqual(['b:src.core', 'b:src.areas'])
    expect(shown).toEqual(
      expect.arrayContaining(['b:src.core.member', 'b:src.areas.books']),
    )
    expect(shown).not.toContain('b:src.core.member:Members')
  })

  it('titles a file with its file name and a folder with its name', () => {
    const titles = new Map(
      nodes(sceneOf(ported, START)).flatMap((node) =>
        node.kind === 'module' ? [[node.id, node.title] as const] : [],
      ),
    )

    expect([titles.get('b:src.main'), titles.get('b:src.core')]).toEqual([
      'main.py',
      'core',
    ])
  })

  it('draws an arrow from inside an opened module from the part beside its target', () => {
    const scene = sceneOf(code, opened('b:src.core', 'b:src.core.member'))

    expect(arrows(scene)).toContainEqual(['b:src.core', 'b:src.areas'])
  })

  it('tells the operations of a collapsed module and the lines of its implementation', () => {
    const core = nodes(sceneOf(code, START)).find(
      (node) => node.id === 'b:src.core',
    )

    expect(
      core?.kind === 'module' && [
        core.operationCount,
        core.implementationLines,
      ],
    ).toEqual([0, 6])
  })
})

describe('a selected rule', () => {
  it('quiets every module it does not name', () => {
    const view = reduce(START, {
      type: 'select',
      selection: { kind: 'rule', id: 'b:features' },
    })
    const quiet = nodes(sceneOf(code, view))
      .filter((node) => 'isQuiet' in node && node.isQuiet)
      .map((node) => node.id)

    expect(quiet).toEqual(['b:src.api', 'a:src/catalog'])
  })
})

describe('the data model lens', () => {
  it('opens only what holds a model, leaves out programs without one and draws their relations', () => {
    const lens = 'model' as const
    const view = reduce(START, {
      type: 'lens',
      lens,
      expanded: LENSES[lens].opens(code),
    })
    const scene = sceneOf(code, view)

    expect(scene.programs.map((program) => program.id)).toEqual(['backend'])
    expect(ids(scene)).toContain('b:src.areas.books:Book')
    expect(ids(scene)).not.toContain('b:src.core.member:Members')
    expect(arrows(scene)).toEqual([
      ['b:src.core.member:Member', 'b:src.areas.books:Book'],
    ])
  })

  it('leaves out the modules that hold no model, and their bands', () => {
    const view = reduce(START, {
      type: 'lens',
      lens: 'model',
      expanded: LENSES.model.opens(code),
    })
    const scene = sceneOf(code, view)

    expect(ids(scene)).not.toContain('b:src.api')
    expect(scene.programs[0]?.bands.map((band) => band.title)).toEqual([
      'core',
      'areas',
    ])
  })
})

describe('the bands of the data model', () => {
  it('bands the modules by level, walling the independent siblings', () => {
    const view = reduce(START, {
      type: 'lens',
      lens: 'model',
      expanded: LENSES.model.opens(unshaped),
    })
    const scene = sceneOf(unshaped, view)
    const areas = nodes(scene).find((node) => node.id === 'b:src.areas')

    expect(
      areas?.kind === 'module' && areas.bands.map((band) => band.title),
    ).toEqual(['books · loans', 'purpose'])
    expect(areas?.kind === 'module' && areas.walls).toEqual([
      ['b:src.areas.loans', 'b:src.areas.books'],
    ])
  })

  it('leaves an opened module of the map without bands or walls', () => {
    const areas = nodes(sceneOf(features, opened('b:src.areas'))).find(
      (node) => node.id === 'b:src.areas',
    )

    expect(areas?.kind === 'module' && areas.bands).toEqual([])
    expect(areas?.kind === 'module' && areas.walls).toEqual([])
  })
})

describe('the changes lens', () => {
  function changesOf(changed: Code, ...open: string[]): Scene {
    return sceneOf(
      changed,
      reduce(START, {
        type: 'lens',
        lens: 'changes',
        expanded: new Set([...LENSES.changes.opens(changed), ...open]),
      }),
    )
  }

  it('draws only what changed, closed inside the modules holding it', () => {
    const scene = changesOf(
      new Code({
        programs: [
          {
            ...backend,
            modules: backend.modules.map((each) =>
              each.id === 'b:src.areas.books'
                ? { ...each, interface: ['b:src.areas.books:Book'] }
                : each,
            ),
            symbols: backend.symbols.map((each) =>
              each.name === 'Book'
                ? { ...each, change: 'changed' as const }
                : each,
            ),
          },
          app,
        ],
        base: 'origin/main',
        since: null,
      }),
    )

    const books = nodes(scene).find((node) => node.id === 'b:src.areas.books')

    expect(scene.programs.map((program) => program.id)).toEqual(['backend'])
    expect(books?.kind === 'module' && books.types).toEqual([
      expect.objectContaining({ name: 'Book', change: 'changed' }),
    ])
    expect(ids(scene)).not.toContain('b:src.areas.books:Book')
    expect(ids(scene)).not.toContain('b:src.api')
    expect(ids(scene)).not.toContain('b:src.core')
  })

  it('leaves out of a changed module opened what it offers unchanged', () => {
    const scene = changesOf(
      new Code({
        programs: [
          {
            ...backend,
            symbols: backend.symbols.map((each) =>
              each.name === 'Members'
                ? { ...each, change: 'changed' as const }
                : each,
            ),
          },
        ],
        base: 'origin/main',
        since: null,
      }),
      'b:src.core.member',
    )

    expect(ids(scene)).toContain('b:src.core.member:Members')
    expect(ids(scene)).not.toContain('b:src.core.member:Member')
  })

  it('draws both ends of a dependency that changed', () => {
    const scene = changesOf(
      new Code({
        programs: [
          {
            ...backend,
            dependencies: backend.dependencies.map((each) =>
              each.source === 'b:src.api' && each.target === 'b:src.core'
                ? { ...each, change: 'added' as const }
                : each,
            ),
          },
        ],
        base: 'origin/main',
        since: null,
      }),
    )

    expect(ids(scene)).toContain('b:src.api')
    expect(ids(scene)).toContain('b:src.core')
    expect(ids(scene)).not.toContain('b:src.areas')
  })
})

describe('a port', () => {
  it('draws as implementing it the arrow of a module whose class realizes a port of the other', () => {
    const kinds = sceneOf(ported, START).arrows.map((arrow) => [
      arrow.from,
      arrow.to,
      arrow.kind,
    ])

    expect(kinds).toContainEqual(['b:src.infra', 'b:src.core', 'realization'])
    expect(kinds).toContainEqual(['b:src.api', 'b:src.core', 'dependency'])
  })

  it('draws a function port a module fills though nothing imports it, with where it is plugged in', () => {
    const arrow = sceneOf(ported, START).arrows.find(
      (each) => each.from === 'b:src.infra' && each.to === 'b:src.api',
    )

    expect(arrow?.kind).toBe('realization')
    expect(arrow?.imports).toEqual([])
    expect(
      arrow?.realizes.flatMap((each) => each.wiring.map((at) => at.line)),
    ).toEqual([3])
  })

  it('fades the composition root and hides its arrows until hovered, landing them on the box', () => {
    const scene = sceneOf(ported, START)
    const from = (id: string) => scene.arrows.find((arrow) => arrow.from === id)
    const main = nodes(scene).find((node) => node.id === 'b:src.main')

    expect([
      from('b:src.main')?.isFromRoot,
      from('b:src.main')?.symbols,
    ]).toEqual([true, []])
    expect(from('b:src.api')?.isFromRoot).toBe(false)
    expect(main?.kind === 'module' && main.isQuiet).toBe(true)
  })
})

describe('a library', () => {
  it('is a tag inside the module that uses it, locked when a rule keeps it there, with no box or arrow of its own', () => {
    const scene = sceneOf(ported, START)
    const core = nodes(scene).find((node) => node.id === 'b:src.core')

    expect(core?.kind === 'module' && core.libraries).toEqual([
      { id: 'b:pydantic', name: 'pydantic', isConfined: true, isBroken: false },
    ])
    expect(ids(scene)).not.toContain('b:pydantic')
    expect(scene.arrows.map((arrow) => arrow.to)).not.toContain('b:pydantic')
  })
})

describe('the rules on the map', () => {
  it('draws at rest a wall between band neighbours, a guard on what only some may import, and a seal on what keeps its inside', () => {
    const scene = sceneOf(ported, START)
    const node = (id: string) => nodes(scene).find((each) => each.id === id)
    const areas = node('b:src.areas')
    const core = node('b:src.core')

    expect(scene.programs[0]?.walls).toEqual([['b:src.api', 'b:src.infra']])
    expect(areas?.kind === 'module' && areas.guard).toEqual(['core'])
    expect(core?.kind === 'module' && core.isSealed).toBe(true)
  })

  it('tells, with the pointer on a module, what it may not import and why', () => {
    const scene = sceneOf(ported, { ...START, hovered: 'b:src.api' })
    const refusal = (id: string) => {
      const found = nodes(scene).find((each) => each.id === id)

      return found?.kind === 'module' ? found.refusal : undefined
    }

    expect([
      refusal('b:src.infra'),
      refusal('b:src.areas'),
      refusal('b:src.core'),
    ]).toEqual(['| same band', 'only core', null])
  })
})

describe('a closed module box', () => {
  it('shows its operations, then the types they speak and what it needs', () => {
    const scene = sceneOf(ported, START)
    const node = (id: string) => {
      const found = nodes(scene).find((each) => each.id === id)

      return found?.kind === 'module' ? found : undefined
    }
    const core = node('b:src.core')
    const api = node('b:src.api')

    expect(core?.rows.map((row) => row.text)).toEqual([
      'Members',
      '.get(user_id, date)',
      '.lend(user_id, date, copy)',
    ])
    expect(core?.types.map((tag) => tag.name)).toEqual(['Member'])
    expect(core?.needs.map((tag) => tag.name)).toEqual(['Repository'])
    expect(core?.operationCount).toBe(2)
    expect(api?.needs.map((tag) => tag.name)).toEqual(['check'])
    expect(api?.operationCount).toBe(1)
  })
})

describe('a broken rule of the model', () => {
  it('marks the card it names and the row of the member, in every lens that draws it', () => {
    const changed = new Code({
      programs: misnamed.programs.map((program) => ({
        ...program,
        symbols: program.symbols.map((each) =>
          each.id === 'b:src.core.user:User'
            ? { ...each, change: 'changed' as const }
            : each,
        ),
      })),
      base: 'origin/main',
      since: null,
    })
    const cardIn = (lens: 'model' | 'changes', expanded: ReadonlySet<string>) =>
      nodes(
        sceneOf(
          lens === 'changes' ? changed : misnamed,
          reduce(START, { type: 'lens', lens, expanded }),
        ),
      ).find((node) => node.id === 'b:src.core.user:User')
    const model = cardIn('model', LENSES.model.opens(misnamed))
    const changes = cardIn(
      'changes',
      new Set(['b:src.core', 'b:src.core.user']),
    )

    expect(
      model?.kind === 'card' && model.broken.map((rule) => rule.id),
    ).toEqual(['b:names'])
    expect(
      model?.kind === 'card' &&
        model.rows.map((row) => row.broken.map((rule) => rule.id)),
    ).toEqual([['b:names'], []])
    expect(
      changes?.kind === 'card' && changes.broken.map((rule) => rule.id),
    ).toEqual(['b:names'])
  })
})

describe('a request to another program', () => {
  it('is an arrow from the module that asks to the one that serves the same route, whatever its parameters are called', () => {
    const requests = sceneOf(requesting, START).arrows.filter(
      (arrow) => arrow.kind === 'request',
    )

    expect(
      requests.map((arrow) => [
        arrow.from,
        arrow.to,
        ...arrow.imports.map((each) => each.text),
      ]),
    ).toEqual([['a:src/shelf', 'b:src.api', '@router.get("/books/{id}")']])
  })

  it('lands inside an opened module on the box of its own functions, which declare the route', () => {
    const requests = sceneOf(requesting, opened('b:src.api')).arrows.filter(
      (arrow) => arrow.kind === 'request',
    )

    expect(requests.map((arrow) => arrow.to)).toEqual(['b:src.api#members'])
  })
})

describe('an opened file', () => {
  const scene = sceneOf(ported, opened('b:src.core', 'b:src.core.member'))
  const find = (id: string) => nodes(scene).find((node) => node.id === id)

  it('stacks what it offers, then the types it speaks, then what it needs', () => {
    const file = find('b:src.core.member')
    const partitions = Object.fromEntries(
      nodes(scene).flatMap((node) =>
        node.kind === 'card' ? [[node.title, node.partition]] : [],
      ),
    )

    expect(
      file?.kind === 'module' && file.bands.map((band) => band.title),
    ).toEqual(['', 'types', 'needs'])
    expect(partitions).toEqual({
      Members: 0,
      member: 0,
      Member: 1,
      Repository: 2,
    })
  })

  it('shows on a card only what is public, a member after a dot', () => {
    const members = find('b:src.core.member:Members')

    expect(
      members?.kind === 'card' && members.rows.map((row) => row.text),
    ).toEqual(['.get(user_id, date)', '.lend(user_id, date, copy)'])
  })

  it('shows each field of a model with its type, and each value of an enumeration', () => {
    const view = opened(
      'b:src.core',
      'b:src.core.user',
      'b:src.areas',
      'b:src.areas.purpose',
    )
    const card = (id: string) =>
      nodes(sceneOf(features, view)).find((node) => node.id === id)
    const user = card('b:src.core.user:User')
    const priority = card('b:src.areas.purpose:Priority')

    expect(
      user?.kind === 'card' && user.rows.map((row) => [row.text, row.type]),
    ).toEqual([
      ['.name', 'str'],
      ['.priorities', 'Priorities | None'],
    ])
    expect(
      priority?.kind === 'card' && priority.rows.map((row) => row.text),
    ).toEqual(['.CALM', '.STRONG'])
  })
})

describe('a type', () => {
  it('reads without the modules it names, its annotations or more than three choices', () => {
    expect(shortType('list[health.WellnessKey]')).toBe('list[WellnessKey]')
    expect(shortType('dt.date')).toBe('date')
    expect(
      shortType(
        'Annotated[health.Sleep | health.State | health.Transit | health.Water | health.Pain, Field(discriminator="key")]',
      ),
    ).toBe('Sleep | State | Transit … +2')
    expect(shortType('dict[health.Key, list[str]] | None')).toBe(
      'dict[Key, list[str]] | None',
    )
  })
})
