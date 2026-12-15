import { spawnSync } from 'node:child_process'
import path from 'node:path'
import type {
  ICruiseResult,
  IDependency,
  IForbiddenRuleType,
} from 'dependency-cruiser'
import ts from 'typescript'
import type {
  Dependency,
  Endpoint,
  Forbidden,
  Source,
  Member,
  Method,
  Module,
  Parameter,
  Program,
  Relation,
  Rule,
  Symbol,
} from './document.ts'

const SOURCES = 'src'
const TESTS = 'tests'
const CODE = /\.[mc]?[jt]sx?$/
const DECLARATION = /\.d\.[mc]?ts$/
const INDEX = /^index\.[mc]?[jt]sx?$/
const LIBRARY = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)\//
const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete'])

type Identity = Pick<Program, 'id' | 'name' | 'path'>

interface Located {
  file: string
  name: string
}

interface Selector {
  path?: string | string[]
  pathNot?: string | string[]
}

interface Place {
  id: string
  path: string
  importer: string
  imported: string
  isTop: boolean
}

interface Argument {
  name: string
  value: ts.Expression
}

export function read(folder: string, identity: Identity): Program {
  const { program, files: ours } = project(folder)
  const cruised = cruise(folder, ours)
  const files = cruised.modules
    .map((module) => module.source)
    .filter(
      (file) =>
        file.startsWith(`${SOURCES}/`) &&
        CODE.test(file) &&
        !DECLARATION.test(file),
    )
  const code = new Code(folder, identity, files, program)
  const tests = code.tested(cruised)

  return {
    id: identity.id,
    name: identity.name,
    path: identity.path,
    modules: [
      ...code.modules(libraries(cruised)),
      ...(tests.length === 0 ? [] : [code.testsModule()]),
    ],
    symbols: code.symbols(),
    dependencies: [...code.dependencies(cruised), ...tests],
    relations: code.relations(),
    rules: (cruised.summary.ruleSetUsed?.forbidden ?? []).map((rule) =>
      code.rule(rule, cruised),
    ),
    forbidden: code.forbidden(cruised.summary.ruleSetUsed?.forbidden ?? []),
    serves: [],
    requests: code.requests(),
    change: null,
  }
}

function cruise(folder: string, files: readonly string[]): ICruiseResult {
  const run = spawnSync(
    path.join(folder, 'node_modules/.bin/depcruise'),
    [...files, '--output-type', 'json'],
    { cwd: folder, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  )
  if (run.stdout === '') {
    throw new Error(
      `dependency-cruiser wrote nothing in ${folder}: ${run.stderr}`,
    )
  }

  return JSON.parse(run.stdout) as ICruiseResult
}

function libraries(cruised: ICruiseResult): string[] {
  return [
    ...new Set(
      cruised.modules
        .filter((module) => module.source.startsWith(`${SOURCES}/`))
        .flatMap((module) => module.dependencies)
        .flatMap((dependency) => libraryOf(dependency.resolved) ?? []),
    ),
  ].sort()
}

function libraryOf(resolved: string): string | undefined {
  return LIBRARY.exec(resolved)?.[1]
}

function folderOf(file: string): string {
  return path.posix.dirname(file)
}

function foldersAbove(file: string): string[] {
  const folders: string[] = []
  for (let folder = folderOf(file); folder !== '.'; folder = folderOf(folder)) {
    folders.push(folder)
  }

  return folders
}

class Code {
  readonly #folder: string
  readonly #identity: Identity
  readonly #files: string[]
  readonly #folders: string[]
  readonly #checker: ts.TypeChecker
  readonly #program: ts.Program

  constructor(
    folder: string,
    identity: Identity,
    files: string[],
    program: ts.Program,
  ) {
    this.#folder = folder
    this.#identity = identity
    this.#files = files
    this.#folders = [...new Set(files.flatMap(foldersAbove))].sort()
    this.#program = program
    this.#checker = this.#program.getTypeChecker()
  }

  moduleId(file: string): string {
    const base = path.posix.basename(file)
    const id = INDEX.test(base) ? folderOf(file) : file.replace(CODE, '')

    return this.idOf(id)
  }

  idOf(local: string): string {
    return `${this.#identity.id}:${local}`
  }

  modules(used: string[]): Module[] {
    const indexOf = new Map(
      this.#files
        .filter((file) => INDEX.test(path.posix.basename(file)))
        .map((file) => [folderOf(file), file]),
    )
    const packages = this.#folders.map((folder): Module => ({
      id: this.idOf(folder),
      name: path.posix.basename(folder),
      parent: folder === SOURCES ? null : this.idOf(folderOf(folder)),
      kind: 'package',
      path: `${this.#identity.path}/${folder}`,
      level: null,
      interface: this.#interface(indexOf.get(folder)),
      change: null,
    }))
    const files = this.#files
      .filter((file) => !INDEX.test(path.posix.basename(file)))
      .map((file): Module => ({
        id: this.moduleId(file),
        name: path.posix.basename(file).replace(CODE, ''),
        parent: this.idOf(folderOf(file)),
        kind: 'file',
        path: `${this.#identity.path}/${file}`,
        level: null,
        interface: this.#interface(file),
        change: null,
      }))
    const libraryModules = used.map((library): Module => ({
      id: this.idOf(library),
      name: library,
      parent: null,
      kind: 'library',
      path: '',
      level: null,
      interface: [],
      change: null,
    }))

    return [...packages, ...files, ...libraryModules]
  }

  symbols(): Symbol[] {
    return this.#files.flatMap((file) => {
      const source = this.#source(file)

      return source.statements.flatMap((statement) =>
        this.#declared(statement).map((declaration) =>
          this.#symbol(file, declaration, source),
        ),
      )
    })
  }

  dependencies(cruised: ICruiseResult): Dependency[] {
    const found = new Map<string, Dependency>()
    for (const module of cruised.modules) {
      if (!this.#files.includes(module.source)) continue
      for (const dependency of module.dependencies) {
        const target = this.#target(dependency)
        if (target === undefined) continue
        const key = `${this.moduleId(module.source)}\n${target}`
        const known = found.get(key) ?? {
          source: this.moduleId(module.source),
          target,
          imports: [],
          symbols: [],
          breaks: [],
          change: null,
        }
        known.imports.push(...this.#imports(module.source, dependency.module))
        known.symbols.push(...this.#imported(module.source, dependency.module))
        known.breaks.push(
          ...(dependency.rules ?? []).map((rule) => this.idOf(rule.name)),
        )
        found.set(key, known)
      }
    }

    return [...found.values()].map((dependency) => ({
      ...dependency,
      symbols: [...new Set(dependency.symbols)],
      breaks: [...new Set(dependency.breaks)].sort(),
    }))
  }

  tested(cruised: ICruiseResult): Dependency[] {
    const found = new Map<string, Dependency>()
    for (const module of cruised.modules) {
      if (!module.source.startsWith(`${TESTS}/`)) continue
      for (const dependency of module.dependencies) {
        if (!this.#files.includes(dependency.resolved)) continue
        const target = this.moduleId(dependency.resolved)
        const known = found.get(target) ?? {
          source: this.idOf(TESTS),
          target,
          imports: [],
          symbols: [],
          breaks: [],
          change: null,
        }
        known.imports.push(...this.#imports(module.source, dependency.module))
        known.symbols.push(...this.#imported(module.source, dependency.module))
        known.breaks.push(
          ...(dependency.rules ?? []).map((rule) => this.idOf(rule.name)),
        )
        found.set(target, known)
      }
    }

    return [...found.values()].map((dependency) => ({
      ...dependency,
      symbols: [...new Set(dependency.symbols)],
      breaks: [...new Set(dependency.breaks)].sort(),
    }))
  }

  testsModule(): Module {
    return {
      id: this.idOf(TESTS),
      name: TESTS,
      parent: null,
      kind: 'tests',
      path: `${this.#identity.path}/${TESTS}`,
      level: null,
      interface: [],
      change: null,
    }
  }

  relations(): Relation[] {
    const merged = new Map<string, Relation>()
    for (const relation of this.#files.flatMap((file) => this.#plugged(file))) {
      const key = [relation.source, relation.target, relation.label].join('\n')
      const known = merged.get(key)
      merged.set(
        key,
        known === undefined
          ? relation
          : { ...known, wiring: [...known.wiring, ...relation.wiring] },
      )
    }

    return [...merged.values()]
  }

  requests(): Endpoint[] {
    return this.#files.flatMap((file) => {
      const source = this.#source(file)
      const found: Endpoint[] = []
      const visit = (node: ts.Node): void => {
        const route = routeOf(node)
        if (route !== undefined) {
          const { line } = source.getLineAndCharacterOfPosition(node.getStart())
          found.push({
            ...route,
            module: this.moduleId(file),
            source: {
              path: `${this.#identity.path}/${file}`,
              line: line + 1,
              text: `${route.method} ${route.path}`,
            },
          })
        }
        ts.forEachChild(node, visit)
      }
      visit(source)

      return found
    })
  }

  #plugged(file: string): Relation[] {
    const source = this.#source(file)
    const found: Relation[] = []
    const visit = (node: ts.Node): void => {
      found.push(...this.#portsFilled(node, file, source))
      ts.forEachChild(node, visit)
    }
    visit(source)

    return found
  }

  #portsFilled(node: ts.Node, file: string, source: ts.SourceFile): Relation[] {
    const callee = calleeOf(node)
    const target = callee === undefined ? undefined : this.#symbolAt(callee)
    if (target === undefined) return []

    return this.#arguments(node).flatMap(({ name, value }): Relation[] => {
      const adapter = this.#isFunction(value)
        ? this.#adapterOf(value)
        : undefined
      if (adapter === undefined) return []
      const { line } = source.getLineAndCharacterOfPosition(value.getStart())

      return [
        {
          source: adapter,
          target,
          kind: 'realization',
          label: name,
          multiplicity: '',
          wiring: [
            {
              path: `${this.#identity.path}/${file}`,
              line: line + 1,
              text: lineOf(source, line),
            },
          ],
          change: null,
        },
      ]
    })
  }

  #arguments(node: ts.Node): Argument[] {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      return node.attributes.properties.flatMap((attribute) =>
        ts.isJsxAttribute(attribute) &&
        attribute.initializer !== undefined &&
        ts.isJsxExpression(attribute.initializer) &&
        attribute.initializer.expression !== undefined
          ? [
              {
                name: attribute.name.getText(),
                value: attribute.initializer.expression,
              },
            ]
          : [],
      )
    }
    if (!ts.isCallExpression(node) && !ts.isNewExpression(node)) return []
    const parameters =
      this.#checker.getResolvedSignature(node)?.getParameters() ?? []

    return (node.arguments ?? []).flatMap((value, index) => {
      const parameter = parameters[Math.min(index, parameters.length - 1)]

      return parameter === undefined
        ? []
        : [{ name: parameter.getName(), value }]
    })
  }

  #isFunction(value: ts.Expression): boolean {
    const expected = this.#checker.getContextualType(value)

    return (
      expected !== undefined &&
      this.#checker.getNonNullableType(expected).getCallSignatures().length > 0
    )
  }

  #adapterOf(
    node: ts.Expression,
    seen: ReadonlySet<ts.Node> = new Set(),
  ): string | undefined {
    const inner = wrappedIn(node)
    if (inner !== undefined) return this.#adapterOf(inner, seen)
    const declaration = this.#declarationAt(node)
    if (declaration === undefined || seen.has(declaration)) return undefined
    const aliased = aliasedBy(declaration)
    if (aliased !== undefined) {
      return this.#adapterOf(aliased, new Set([...seen, declaration]))
    }

    return this.#symbolOf(
      ts.isClassDeclaration(declaration.parent)
        ? declaration.parent
        : declaration,
    )
  }

  #symbolAt(node: ts.Node): string | undefined {
    const declaration = this.#declarationAt(node)

    return declaration === undefined ? undefined : this.#symbolOf(declaration)
  }

  #declarationAt(node: ts.Node): ts.Declaration | undefined {
    const named = ts.isPropertyAccessExpression(node) ? node.name : node
    if (!ts.isIdentifier(named)) return undefined
    const found = this.#checker.getSymbolAtLocation(named)

    return found === undefined
      ? undefined
      : this.#targetOf(found).declarations?.[0]
  }

  #symbolOf(declaration: ts.Declaration): string | undefined {
    const source = declaration.getSourceFile()
    const file = path.relative(this.#folder, source.fileName)
    if (!this.#files.includes(file)) return undefined
    const isTopLevel = source.statements.some((statement) =>
      this.#declared(statement).includes(declaration),
    )

    return isTopLevel
      ? `${this.moduleId(file)}:${this.#nameOf(declaration) ?? 'default'}`
      : undefined
  }

  rule(rule: IForbiddenRuleType, cruised: ICruiseResult): Rule {
    const targets = [
      ...this.#files.map((file) => ({ id: this.moduleId(file), path: file })),
      ...this.#folders.map((folder) => ({
        id: this.idOf(folder),
        path: `${folder}/`,
      })),
      ...libraries(cruised).map((library) => ({
        id: this.idOf(library),
        path: `node_modules/${library}/`,
      })),
    ]
    const named = targets
      .filter((target) => names(rule, target.path))
      .map((target) => target.id)

    const name = rule.name
    if (name === undefined) {
      throw new Error(
        `A dependency-cruiser rule needs a name to be shown: ${JSON.stringify(rule)}`,
      )
    }
    const broken = cruised.summary.violations.filter(
      (violation) => violation.rule.name === name,
    )

    return {
      id: this.idOf(name),
      name,
      kind: 'forbidden',
      definition: `from: ${JSON.stringify(rule.from)}\nto: ${JSON.stringify(toOf(rule))}`,
      modules: [...new Set(named)].sort(),
      allowed: this.#allowedBy(rule),
      is_kept: broken.length === 0,
      violations: broken.map((violation) => {
        const stops = [
          violation.from,
          ...(violation.cycle ?? [{ name: violation.to }]).map(
            (each) => each.name,
          ),
        ]

        return stops
          .slice(1)
          .flatMap((to, index) =>
            this.#importsBetween(cruised, stops[index] ?? '', to),
          )
      }),
      change: null,
      breaking: [],
    }
  }

  forbidden(rules: readonly IForbiddenRuleType[]): Forbidden[] {
    const targets = this.#places()

    return this.#top().flatMap((source) =>
      targets
        .filter(
          (target) =>
            !target.path.startsWith(source.path) &&
            !source.path.startsWith(target.path),
        )
        .flatMap((target): Forbidden[] => {
          const breaking = rules.filter((rule) =>
            forbids(rule, source.importer, target.imported),
          )

          return breaking.length === 0
            ? []
            : [
                {
                  source: source.id,
                  target: target.id,
                  rules: breaking.flatMap((rule) =>
                    rule.name === undefined ? [] : [this.idOf(rule.name)],
                  ),
                },
              ]
        }),
    )
  }

  #allowedBy(rule: IForbiddenRuleType): string[] {
    const only = rule.from.pathNot
    if (Object.keys(rule.from).length !== 1 || only === undefined) return []

    return this.#top()
      .filter((place) =>
        [only]
          .flat()
          .some((pattern) => new RegExp(pattern).test(place.importer)),
      )
      .map((place) => place.id)
  }

  #top(): Place[] {
    return this.#places().filter(
      (place) => folderOf(place.importer) === SOURCES || place.isTop,
    )
  }

  #places(): Place[] {
    const indexOf = new Map(
      this.#files
        .filter((file) => INDEX.test(path.posix.basename(file)))
        .map((file) => [folderOf(file), file]),
    )

    return [
      ...this.#folders
        .filter((folder) => folder !== SOURCES)
        .map((folder) => {
          const index = indexOf.get(folder) ?? `${folder}/index.ts`

          return {
            id: this.idOf(folder),
            path: `${folder}/`,
            importer: index,
            imported: index,
            isTop: folderOf(folder) === SOURCES,
          }
        }),
      ...this.#files
        .filter((file) => !INDEX.test(path.posix.basename(file)))
        .map((file) => ({
          id: this.moduleId(file),
          path: file,
          importer: file,
          imported: file,
          isTop: false,
        })),
    ]
  }

  #importsBetween(cruised: ICruiseResult, from: string, to: string): Source[] {
    return (
      cruised.modules.find((module) => module.source === from)?.dependencies ??
      []
    )
      .filter((dependency) => dependency.resolved === to)
      .flatMap((dependency) => this.#imports(from, dependency.module))
  }

  #target(dependency: IDependency): string | undefined {
    const library = libraryOf(dependency.resolved)
    if (library !== undefined) return this.idOf(library)

    return this.#files.includes(dependency.resolved)
      ? this.moduleId(dependency.resolved)
      : undefined
  }

  #imports(file: string, specifier: string): Source[] {
    const source = this.#source(file)
    const found = importsOf(source, specifier).map((node) => ({
      path: `${this.#identity.path}/${file}`,
      line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
      text: textOf(node),
    }))
    if (found.length === 0) {
      throw new Error(
        `dependency-cruiser found ${file} using ${specifier}, but no import of it`,
      )
    }

    return found
  }

  #imported(file: string, specifier: string): string[] {
    return importsOf(this.#source(file), specifier)
      .flatMap(namedIn)
      .flatMap((name) => {
        const declaration = this.#declarationAt(name)

        return declaration === undefined
          ? []
          : (this.#symbolOf(declaration) ?? [])
      })
  }

  #source(file: string): ts.SourceFile {
    const source = this.#program.getSourceFile(path.join(this.#folder, file))
    if (source === undefined) {
      throw new Error(
        `${file} is not in the TypeScript project of ${this.#folder}`,
      )
    }

    return source
  }

  #interface(file: string | undefined): string[] {
    if (file === undefined) return []
    const module = this.#checker.getSymbolAtLocation(this.#source(file))
    if (module === undefined) return []

    return this.#checker.getExportsOfModule(module).flatMap((exported) => {
      const located = this.#located(exported)

      return located === undefined
        ? []
        : [`${this.moduleId(located.file)}:${located.name}`]
    })
  }

  #located(exported: ts.Symbol): Located | undefined {
    const target = this.#targetOf(exported)
    const declaration = target.declarations?.[0]
    if (declaration === undefined) return undefined
    const file = path.relative(
      this.#folder,
      declaration.getSourceFile().fileName,
    )
    const name = this.#nameOf(declaration) ?? target.getName()

    return this.#files.includes(file) ? { file, name } : undefined
  }

  #declared(statement: ts.Statement): ts.Declaration[] {
    if (ts.isVariableStatement(statement)) {
      return [...statement.declarationList.declarations]
    }
    const isNamed =
      ts.isFunctionDeclaration(statement) ||
      ts.isClassDeclaration(statement) ||
      ts.isInterfaceDeclaration(statement) ||
      ts.isTypeAliasDeclaration(statement) ||
      ts.isEnumDeclaration(statement)

    return isNamed && statement.name !== undefined ? [statement] : []
  }

  #nameOf(declaration: ts.Declaration): string | undefined {
    const name = ts.getNameOfDeclaration(declaration)

    return name === undefined ? undefined : name.getText()
  }

  #symbol(
    file: string,
    declaration: ts.Declaration,
    source: ts.SourceFile,
  ): Symbol {
    const name = this.#nameOf(declaration) ?? 'default'
    const shown = ts.isVariableDeclaration(declaration)
      ? declaration.parent.parent
      : declaration
    const { line } = source.getLineAndCharacterOfPosition(shown.getStart())
    const symbol: Symbol = {
      id: `${this.moduleId(file)}:${name}`,
      module: this.moduleId(file),
      name,
      kind: 'constant',
      is_public: this.#isExported(declaration, source),
      parameters: [],
      returns: '',
      type: '',
      fields: [],
      methods: [],
      bases: [],
      source: {
        path: `${this.#identity.path}/${file}`,
        line: line + 1,
        text: shown.getText(),
      },
      change: null,
    }
    const callable = functionOf(declaration)
    if (callable !== undefined) {
      return {
        ...symbol,
        kind: 'function',
        parameters: this.#parameters(callable),
        returns: this.#returns(callable),
      }
    }
    if (ts.isClassDeclaration(declaration))
      return { ...symbol, ...this.#class(declaration) }
    if (ts.isInterfaceDeclaration(declaration)) {
      return {
        ...symbol,
        kind: 'type',
        fields: this.#fields(declaration.members),
        bases: basesOf(declaration),
      }
    }
    if (ts.isTypeAliasDeclaration(declaration)) {
      return {
        ...symbol,
        kind: 'type',
        type: textOf(declaration.type),
        fields: ts.isTypeLiteralNode(declaration.type)
          ? this.#fields(declaration.type.members)
          : [],
      }
    }
    if (ts.isEnumDeclaration(declaration)) {
      return {
        ...symbol,
        kind: 'enumeration',
        fields: declaration.members.map((member) => ({
          name: member.name.getText(),
          type: textOf(member.initializer) ?? '',
          is_public: true,
          change: null,
        })),
      }
    }

    return { ...symbol, type: this.#typeOf(declaration) }
  }

  #class(
    declaration: ts.ClassDeclaration,
  ): Pick<Symbol, 'kind' | 'parameters' | 'fields' | 'methods' | 'bases'> {
    const constructor = declaration.members.find(ts.isConstructorDeclaration)

    return {
      kind: 'class',
      parameters:
        constructor === undefined ? [] : this.#parameters(constructor),
      fields: declaration.members
        .filter(ts.isPropertyDeclaration)
        .map((member): Member => ({
          name: member.name.getText(),
          type: textOf(member.type) ?? this.#typeOf(member),
          is_public: isPublic(member),
          change: null,
        })),
      methods: declaration.members
        .filter(ts.isMethodDeclaration)
        .map((member): Method => ({
          name: member.name.getText(),
          parameters: this.#parameters(member),
          returns: this.#returns(member),
          is_public: isPublic(member),
          change: null,
        })),
      bases: basesOf(declaration),
    }
  }

  #fields(members: ts.NodeArray<ts.TypeElement>): Member[] {
    return members.flatMap((member): Member[] =>
      ts.isPropertySignature(member) || ts.isMethodSignature(member)
        ? [
            {
              name: `${member.name.getText()}${member.questionToken === undefined ? '' : '?'}`,
              type: textOf(member.type) ?? this.#typeOf(member),
              is_public: true,
              change: null,
            },
          ]
        : [],
    )
  }

  #parameters(callable: ts.SignatureDeclaration): Parameter[] {
    return callable.parameters.map((parameter) => ({
      name: `${parameter.dotDotDotToken === undefined ? '' : '...'}${textOf(parameter.name)}${parameter.questionToken === undefined ? '' : '?'}`,
      type: textOf(parameter.type) ?? this.#typeOf(parameter),
      default: textOf(parameter.initializer) ?? '',
    }))
  }

  #returns(callable: ts.SignatureDeclaration): string {
    if (callable.type !== undefined) return textOf(callable.type)
    const signature = this.#checker.getSignatureFromDeclaration(callable)

    return signature === undefined
      ? ''
      : this.#checker.typeToString(
          this.#checker.getReturnTypeOfSignature(signature),
        )
  }

  #typeOf(node: ts.Node): string {
    return oneLine(
      this.#checker.typeToString(this.#checker.getTypeAtLocation(node)),
    )
  }

  #isExported(declaration: ts.Declaration, source: ts.SourceFile): boolean {
    const module = this.#checker.getSymbolAtLocation(source)
    const own = this.#checker.getSymbolAtLocation(
      ts.getNameOfDeclaration(declaration) ?? declaration,
    )
    if (module === undefined || own === undefined) return false

    return this.#checker
      .getExportsOfModule(module)
      .some((exported) => this.#targetOf(exported) === own)
  }

  #targetOf(exported: ts.Symbol): ts.Symbol {
    return exported.flags & ts.SymbolFlags.Alias
      ? this.#checker.getAliasedSymbol(exported)
      : exported
  }
}

function project(folder: string): { program: ts.Program; files: string[] } {
  const own = parsed(path.join(folder, 'tsconfig.json'))
  const referenced = (own.projectReferences ?? []).map((reference) =>
    parsed(ts.resolveProjectReferencePath(reference)),
  )
  const rootNames = [
    ...own.fileNames,
    ...referenced.flatMap((each) => each.fileNames),
  ]

  return {
    program: ts.createProgram({ rootNames, options: own.options }),
    files: rootNames
      .map((file) => path.relative(folder, file))
      .filter(
        (file) => !file.startsWith('..') && !file.includes('node_modules'),
      ),
  }
}

function parsed(configuration: string): ts.ParsedCommandLine {
  const found = ts.getParsedCommandLineOfConfigFile(
    configuration,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
        throw new Error(
          ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
        )
      },
    },
  )
  if (found === undefined) throw new Error(`Could not read ${configuration}`)

  return found
}

function importsOf(source: ts.SourceFile, specifier: string): ts.Node[] {
  const found: ts.Node[] = []
  const visit = (node: ts.Node): void => {
    if (namesModule(node, specifier)) found.push(node)
    else ts.forEachChild(node, visit)
  }
  visit(source)

  return found
}

function namesModule(node: ts.Node, specifier: string): boolean {
  const named = (literal: ts.Node | undefined) =>
    literal !== undefined &&
    ts.isStringLiteralLike(literal) &&
    literal.text === specifier
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    return named(node.moduleSpecifier)
  }
  if (ts.isImportTypeNode(node)) {
    return ts.isLiteralTypeNode(node.argument) && named(node.argument.literal)
  }
  if (ts.isCallExpression(node)) {
    const isLoad =
      node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === 'require')

    return isLoad && named(node.arguments[0])
  }

  return false
}

function namedIn(node: ts.Node): ts.Node[] {
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause
    const bindings = clause?.namedBindings

    return [
      ...(clause?.name === undefined ? [] : [clause.name]),
      ...(bindings !== undefined && ts.isNamedImports(bindings)
        ? bindings.elements.map((element) => element.name)
        : []),
    ]
  }
  if (ts.isExportDeclaration(node)) {
    const clause = node.exportClause

    return clause !== undefined && ts.isNamedExports(clause)
      ? clause.elements.map((element) => element.name)
      : []
  }

  return []
}

function calleeOf(node: ts.Node): ts.Node | undefined {
  if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
    return node.tagName
  }

  return ts.isCallExpression(node) || ts.isNewExpression(node)
    ? node.expression
    : undefined
}

function routeOf(node: ts.Node): { method: string; path: string } | undefined {
  if (!ts.isCallExpression(node)) return undefined
  if (!ts.isPropertyAccessExpression(node.expression)) return undefined
  const method = node.expression.name.text
  const url = urlOf(node.arguments[0])

  return HTTP_METHODS.has(method) && url?.startsWith('/') === true
    ? { method: method.toUpperCase(), path: url }
    : undefined
}

function urlOf(argument: ts.Expression | undefined): string | undefined {
  if (argument === undefined) return undefined
  if (ts.isStringLiteralLike(argument)) return argument.text
  if (!ts.isObjectLiteralExpression(argument)) return undefined
  const url = argument.properties
    .filter(ts.isPropertyAssignment)
    .find((each) => ts.isIdentifier(each.name) && each.name.text === 'url')

  return url !== undefined && ts.isStringLiteralLike(url.initializer)
    ? url.initializer.text
    : undefined
}

function lineOf(source: ts.SourceFile, line: number): string {
  const starts = source.getLineStarts()

  return source.text.slice(starts[line], starts[line + 1]).trim()
}

function basesOf(
  declaration: ts.ClassDeclaration | ts.InterfaceDeclaration,
): string[] {
  return (declaration.heritageClauses ?? []).flatMap((clause) =>
    clause.types.map((type) => textOf(type)),
  )
}

function functionOf(
  declaration: ts.Declaration,
): ts.SignatureDeclaration | undefined {
  if (ts.isFunctionDeclaration(declaration)) return declaration
  if (!ts.isVariableDeclaration(declaration)) return undefined
  const value = declaration.initializer

  return value !== undefined &&
    (ts.isArrowFunction(value) || ts.isFunctionExpression(value))
    ? value
    : undefined
}

function isPublic(member: ts.ClassElement): boolean {
  const flags = ts.getCombinedModifierFlags(member)

  return (
    (flags & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) === 0 &&
    !ts.isPrivateIdentifier(member.name ?? ts.factory.createIdentifier(''))
  )
}

function forbids(
  rule: IForbiddenRuleType,
  importer: string,
  imported: string,
): boolean {
  const to = toOf(rule)
  const isSimple = (selector: object) =>
    Object.keys(selector).every((key) => key === 'path' || key === 'pathNot')
  if (!isSimple(rule.from) || !isSimple(to)) return false
  const from = [rule.from.path ?? []]
    .flat()
    .map((pattern) => new RegExp(pattern).exec(importer))
  const matched = from.find((each) => each !== null)
  if (rule.from.path !== undefined && matched === undefined) return false
  const groups = matched ?? []
  const resolved = (pattern: string) =>
    new RegExp(
      pattern.replace(/\$(\d)/g, (_, n: string) => groups[Number(n)] ?? ''),
    )
  const isAny = (patterns: string | string[] | undefined, text: string) =>
    [patterns ?? []].flat().some((pattern) => resolved(pattern).test(text))

  return (
    !isAny(rule.from.pathNot, importer) &&
    (to.path === undefined || isAny(to.path, imported)) &&
    !isAny(to.pathNot, imported)
  )
}

function toOf(rule: IForbiddenRuleType): Selector {
  return 'to' in rule ? rule.to : {}
}

function names(rule: IForbiddenRuleType, target: string): boolean {
  const to = toOf(rule)

  return [rule.from.path, rule.from.pathNot, to.path, to.pathNot]
    .flatMap((patterns) => (patterns === undefined ? [] : [patterns].flat()))
    .some((pattern) =>
      new RegExp(pattern.replace(/\$\d/g, '[^/]+')).test(target),
    )
}

const printer = ts.createPrinter({ removeComments: true })

function textOf(node: ts.Node): string
function textOf(node: ts.Node | undefined): string | undefined
function textOf(node: ts.Node | undefined): string | undefined {
  return node === undefined
    ? undefined
    : oneLine(
        printer.printNode(ts.EmitHint.Unspecified, node, node.getSourceFile()),
      )
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/[;,] ([}\])])/g, ' $1')
}

if (import.meta.main) {
  const [folder, id, name, where] = process.argv.slice(2)
  if (
    folder === undefined ||
    id === undefined ||
    name === undefined ||
    where === undefined
  ) {
    throw new Error('Usage: typescript.mts <folder> <id> <name> <path>')
  }
  process.stdout.write(
    JSON.stringify(read(path.resolve(folder), { id, name, path: where })),
  )
}

function wrappedIn(node: ts.Expression): ts.Expression | undefined {
  return ts.isCallExpression(node) ||
    ts.isNewExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isNonNullExpression(node)
    ? node.expression
    : undefined
}

function aliasedBy(declaration: ts.Declaration): ts.Expression | undefined {
  return ts.isVariableDeclaration(declaration) &&
    functionOf(declaration) === undefined
    ? declaration.initializer
    : undefined
}
