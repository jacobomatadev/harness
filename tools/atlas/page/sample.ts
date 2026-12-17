import type {
  Dependency,
  Endpoint,
  Method,
  Module,
  Program,
  Relation,
  Rule,
  Structure,
  Symbol,
} from '../structure/document.ts'
import { Code } from './scene.ts'

export function module(
  id: string,
  parent: string | null,
  extra: Partial<Module> = {},
): Module {
  return {
    id,
    name: id.split(/[.:/]/).at(-1) ?? id,
    parent,
    kind: 'package',
    path: '',
    file: '',
    level: null,
    interface: [],
    change: null,
    ...extra,
  }
}

export function symbol(
  id: string,
  kind: Symbol['kind'],
  extra: Partial<Symbol> = {},
): Symbol {
  return {
    id,
    module: id.slice(0, id.lastIndexOf(':')),
    name: id.slice(id.lastIndexOf(':') + 1),
    kind,
    is_public: true,
    parameters: [],
    returns: '',
    type: '',
    fields: [],
    methods: [],
    bases: [],
    source: { path: '', line: 1, text: '' },
    change: null,
    ...extra,
  }
}

function method(name: string, parameters: string[]): Method {
  return {
    name,
    parameters: parameters.map((each) => ({
      name: each,
      type: '',
      default: '',
    })),
    returns: '',
    is_public: true,
    change: null,
  }
}

export function dependency(
  source: string,
  target: string,
  breaks: string[] = [],
  symbols: string[] = [],
): Dependency {
  return {
    source,
    target,
    imports: [{ path: 'x.py', line: 1, text: '' }],
    symbols,
    breaks,
    change: null,
  }
}

function relation(source: string, target: string): Relation {
  return {
    source,
    target,
    kind: 'composition',
    label: 'part',
    multiplicity: '*',
    wiring: [],
    change: null,
  }
}

function realization(
  source: string,
  target: string,
  label = '',
  wiring: Relation['wiring'] = [],
): Relation {
  return {
    source,
    target,
    kind: 'realization',
    label,
    multiplicity: '',
    wiring,
    change: null,
  }
}

export function rule(id: string, modules: string[], isKept = true): Rule {
  return {
    id,
    name: id,
    kind: 'protected',
    definition: '',
    modules,
    allowed: [],
    is_kept: isKept,
    violations: [],
    change: null,
    breaking: [],
  }
}

export const backend: Program = {
  id: 'backend',
  name: 'Backend',
  path: 'backend',
  rules_file: 'backend/pyproject.toml',
  modules: [
    module('b:src', null),
    module('b:src.api', 'b:src', { level: 0 }),
    module('b:src.core', 'b:src', {
      level: 1,
      interface: ['b:src.core.member:Member'],
    }),
    module('b:src.core.member', 'b:src.core', { kind: 'file' }),
    module('b:src.areas', 'b:src', { level: 2 }),
    module('b:src.areas.books', 'b:src.areas', { kind: 'file' }),
    module('b:pydantic', null, { kind: 'library' }),
  ],
  symbols: [
    symbol('b:src.core.member:Member', 'model'),
    symbol('b:src.core.member:Members', 'class', {
      methods: [
        method('get', ['user_id', 'date']),
        method('lend', ['user_id', 'date', 'copy']),
        { ...method('forget', []), name: '_forget', is_public: false },
      ],
      source: {
        path: '',
        line: 1,
        text: 'class Members:\n    def get(self): ...\n    def lend(self): ...',
      },
    }),
    symbol('b:src.core.member:lend', 'function'),
    symbol('b:src.core.member:_helper', 'function', { is_public: false }),
    symbol('b:src.areas.books:Book', 'model'),
  ],
  dependencies: [
    dependency('b:src.api', 'b:src.core'),
    dependency('b:src.api', 'b:src.areas.books', ['b:features']),
    dependency('b:src.core.member', 'b:src.areas.books'),
    dependency('b:src.core.member', 'b:pydantic'),
  ],
  relations: [relation('b:src.core.member:Member', 'b:src.areas.books:Book')],
  rules: [rule('b:features', ['b:src.areas', 'b:src.core'], false)],
  forbidden: [],
  serves: [],
  requests: [],
  change: null,
}

export const app: Program = {
  id: 'app',
  name: 'App',
  path: 'frontend/app',
  rules_file: 'frontend/app/.dependency-cruiser.cjs',
  modules: [module('a:src', null), module('a:src/catalog', 'a:src')],
  symbols: [],
  dependencies: [],
  relations: [],
  rules: [],
  forbidden: [],
  serves: [],
  requests: [],
  change: null,
}

function endpoint(route: string, owner: string, text: string): Endpoint {
  const [verb = '', url = ''] = route.split(' ')

  return {
    method: verb,
    path: url,
    module: owner,
    source: { path: '', line: 1, text },
  }
}

export const requesting = new Code({
  programs: [
    {
      ...backend,
      modules: [
        ...backend.modules,
        module('b:src.infra', 'b:src', { level: 0 }),
      ],
      symbols: [...backend.symbols, symbol('b:src.api:create_app', 'function')],
      serves: [
        endpoint('GET /books/{id}', 'b:src.api', '@router.get("/books/{id}")'),
        endpoint('GET /members', 'b:src.api', '@router.get("/members")'),
      ],
    },
    {
      ...app,
      modules: [
        ...app.modules,
        module('a:src/shelf', 'a:src'),
        module('a:src/shelf/remote', 'a:src/shelf', { kind: 'file' }),
      ],
      requests: [
        endpoint('GET /books/{book}', 'a:src/shelf/remote', 'get({ url })'),
        endpoint('DELETE /books/{book}', 'a:src/shelf/remote', 'del()'),
      ],
    },
  ],
  base: null,
  since: null,
} satisfies Structure)

export const code = new Code({
  programs: [backend, app],
  base: null,
  since: null,
} satisfies Structure)

export const ported = new Code({
  programs: [
    {
      ...backend,
      modules: [
        ...backend.modules.map((each) =>
          each.id === 'b:src.core'
            ? {
                ...each,
                interface: [
                  'b:src.core.member:Members',
                  'b:src.core.member:Member',
                  'b:src.core.member:Repository',
                ],
              }
            : each.id === 'b:src.api'
              ? { ...each, interface: ['b:src.api:create_app'] }
              : each,
        ),
        module('b:src.main', 'b:src', { kind: 'file', path: 'main.py' }),
        module('b:src.infra', 'b:src', { level: 0 }),
        module('b:src.infra.store', 'b:src.infra', { kind: 'file' }),
      ],
      symbols: [
        ...backend.symbols,
        symbol('b:src.core.member:Repository', 'protocol'),
        symbol('b:src.api:create_app', 'function'),
        symbol('b:src.infra.store:Store', 'class'),
      ],
      dependencies: [
        ...backend.dependencies.map((each) =>
          each.source === 'b:src.api' && each.target === 'b:src.core'
            ? { ...each, symbols: ['b:src.core.member:Member'] }
            : each,
        ),
        dependency('b:src.infra.store', 'b:src.core'),
        dependency('b:src.main', 'b:src.api', [], ['b:src.api:create_app']),
        dependency('b:src.main', 'b:src.infra.store'),
      ],
      relations: [
        ...backend.relations,
        realization('b:src.infra.store:Store', 'b:src.core.member:Repository'),
        realization(
          'b:src.infra.store:Store',
          'b:src.api:create_app',
          'check',
          [{ path: 'main.py', line: 3, text: 'check=Store().check' }],
        ),
      ],
      rules: [
        ...backend.rules,
        rule('b:models-stay-in-core', ['b:pydantic', 'b:src.core']),
        { ...rule('b:layers', []), kind: 'layers' },
        { ...rule('b:only-core', []), allowed: ['b:src.core'] },
        rule('b:interface', []),
      ],
      forbidden: [
        { source: 'b:src.api', target: 'b:src.infra', rules: ['b:layers'] },
        { source: 'b:src.infra', target: 'b:src.api', rules: ['b:layers'] },
        { source: 'b:src.core', target: 'b:src.api', rules: ['b:layers'] },
        {
          source: 'b:src.api',
          target: 'b:src.areas',
          rules: ['b:only-core'],
        },
        {
          source: 'b:src.infra',
          target: 'b:src.areas',
          rules: ['b:only-core'],
        },
        ...['b:src.api', 'b:src.infra', 'b:src.main', 'b:src.areas'].map(
          (source) => ({
            source,
            target: 'b:src.core.member',
            rules: ['b:interface'],
          }),
        ),
      ],
    },
  ],
  base: null,
  since: null,
} satisfies Structure)

const layered: Program = {
  id: 'backend',
  name: 'Backend',
  path: 'backend',
  rules_file: 'backend/pyproject.toml',
  modules: [
    module('b:src', null),
    module('b:src.core', 'b:src', { level: 0 }),
    module('b:src.core.user', 'b:src.core', { kind: 'file' }),
    module('b:src.core.member', 'b:src.core', { kind: 'file' }),
    module('b:src.areas', 'b:src', { level: 1 }),
    module('b:src.areas.loans', 'b:src.areas', { level: 0 }),
    module('b:src.areas.books', 'b:src.areas', { level: 0 }),
    module('b:src.areas.purpose', 'b:src.areas', { level: 1 }),
  ],
  symbols: [
    symbol('b:src.core.user:User', 'model', {
      fields: [
        {
          name: 'name',
          type: 'Annotated[str, Field(min_length=1, max_length=20)]',
          is_public: true,
          change: null,
        },
        {
          name: 'priorities',
          type: 'purpose.Priorities | None',
          is_public: true,
          change: null,
        },
      ],
    }),
    symbol('b:src.core.user:Profile', 'model'),
    symbol('b:src.core.member:Member', 'model'),
    symbol('b:src.core.member:Copy', 'model'),
    symbol('b:src.areas.loans:Loan', 'model'),
    symbol('b:src.areas.loans:Dish', 'model'),
    symbol('b:src.areas.books:Fine', 'model'),
    symbol('b:src.areas.books:Policy', 'model'),
    symbol('b:src.areas.purpose:Priority', 'enumeration', {
      fields: ['CALM', 'STRONG'].map((name) => ({
        name,
        type: '',
        is_public: true,
        change: null,
      })),
    }),
  ],
  dependencies: [
    dependency('b:src.core.user', 'b:src.areas.purpose'),
    dependency('b:src.areas.books', 'b:src.areas.purpose'),
  ],
  relations: [
    relation('b:src.core.user:User', 'b:src.core.user:Profile'),
    relation('b:src.core.user:User', 'b:src.areas.purpose:Priority'),
    relation('b:src.core.user:User', 'b:src.areas.books:Fine'),
    relation('b:src.core.member:Member', 'b:src.core.member:Copy'),
    relation('b:src.core.member:Copy', 'b:src.areas.loans:Loan'),
    relation('b:src.areas.loans:Loan', 'b:src.areas.loans:Dish'),
    relation('b:src.areas.books:Policy', 'b:src.areas.purpose:Priority'),
  ],
  rules: [
    {
      ...rule('b:features', ['b:src.areas.loans', 'b:src.areas.books']),
      name: 'Features depend one way',
      kind: 'layers',
    },
  ],
  forbidden: [
    {
      source: 'b:src.areas.loans',
      target: 'b:src.areas.books',
      rules: ['b:features'],
    },
    {
      source: 'b:src.areas.books',
      target: 'b:src.areas.loans',
      rules: ['b:features'],
    },
  ],
  serves: [],
  requests: [],
  change: null,
}

export const features = new Code({
  programs: [layered],
  base: null,
  since: null,
} satisfies Structure)

export const unshaped = new Code({
  programs: [
    {
      ...layered,
      modules: layered.modules.map((each) =>
        each.id === 'b:src.core' ? { ...each, level: null } : each,
      ),
    },
  ],
  base: null,
  since: null,
} satisfies Structure)

export const misnamed = new Code({
  programs: [
    {
      ...layered,
      rules: [
        ...layered.rules,
        {
          ...rule('b:names', [], false),
          name: 'Held models are named',
          kind: 'glossary_names',
          breaking: [
            { symbol: 'b:src.core.user:User', member: '' },
            { symbol: 'b:src.core.user:User', member: 'name' },
          ],
        },
      ],
    },
  ],
  base: null,
  since: null,
} satisfies Structure)
