import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import ELK from 'elkjs/lib/elk.bundled.js'
import { Window } from 'happy-dom'
import { AvoidLib } from 'libavoid-js'
import type { Structure } from '../structure/document.ts'
import type { Font } from './layout.ts'
import { LENS_NAMES, START, type Lens } from './view.ts'

const TOOL = path.resolve(import.meta.dirname, '..')
const REPOSITORY = process.env['VIEWER_REPOSITORY']
const ADVANCE_PER_EM = 0.6
const sizes = new Map<Font, number>()
const USAGE = `Prints the drawing of the code for a chat: a <style> with what it uses and one <svg>.

  --lens map|model|changes   what to look at (map)
  --program FOLDER                 only the program in this folder, again for more
  --expand ID                      open this module, again for more
  --focus ID                       frame only this module, again for more (what the lens brings out)
  --base REVISION                  mark what changed since it (origin/HEAD, the default branch)
`

process.on('uncaughtException', (error) => {
  process.stderr.write(`${error.message}\n`)
  process.exit(1)
})

const { values } = parseArgs({
  options: {
    lens: { type: 'string', default: 'map' },
    program: { type: 'string', multiple: true, default: [] },
    expand: { type: 'string', multiple: true, default: [] },
    focus: { type: 'string', multiple: true, default: [] },
    base: { type: 'string', default: 'origin/HEAD' },
    help: { type: 'boolean', default: false },
  },
})

if (values.help) {
  process.stdout.write(USAGE)
  process.exit(0)
}

const lens = values.lens
if (!isLens(lens))
  throw new Error(
    `No lens is called ${lens}: there are ${LENS_NAMES.join(', ')}.`,
  )

await AvoidLib.load()
const stylesheet = readFileSync(path.join(TOOL, 'page/style.css'), 'utf8')
const window = new Window()
window.document.head.innerHTML = `<style>${stylesheet}</style>`
Object.assign(globalThis, {
  window,
  document: window.document,
  Node: window.Node,
})

const { Code, LENSES } = await import('./scene.ts')
const { snapshot } = await import('./snapshot.ts')

const structure = read()
const code = new Code({
  ...structure,
  programs: chosen(structure, values.program),
})
if (
  lens === 'changes' &&
  !code.programs.some((program) => LENSES.changes.keepsProgram(program))
)
  throw new Error(
    `Nothing changes against ${code.base ?? values.base}: map and model show the code as it is.`,
  )
const opened = new Set([...LENSES[lens].opens(code), ...values.expand])
process.stdout.write(
  await snapshot(
    code,
    { ...START, lens, expanded: opened },
    stylesheet,
    new ELK(),
    measure,
    values.focus,
  ),
)

function isLens(name: string): name is Lens {
  return (LENS_NAMES as readonly string[]).includes(name)
}

function read(): Structure {
  const json = execFileSync(
    'uv',
    [
      'run',
      '--quiet',
      'python',
      '-m',
      'structure',
      ...(REPOSITORY === undefined ? [] : [REPOSITORY]),
      '--base',
      values.base,
    ],
    { cwd: TOOL, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  )

  return JSON.parse(json) as Structure
}

function chosen(described: Structure, ids: readonly string[]) {
  if (ids.length === 0) return described.programs
  const unknown = ids.filter(
    (id) => !described.programs.some((program) => program.id === id),
  )
  if (unknown.length > 0)
    throw new Error(
      `No program is called ${unknown.join(', ')}: there are ${described.programs.map((program) => program.id).join(', ')}.`,
    )

  return described.programs.filter((program) => ids.includes(program.id))
}

function measure(text: string, font: Font): number {
  return text.length * sizeOf(font) * ADVANCE_PER_EM
}

function sizeOf(font: Font): number {
  const known = sizes.get(font)
  if (known !== undefined) return known
  const probe = window.document.createElementNS(
    'http://www.w3.org/2000/svg',
    'text',
  )
  probe.setAttribute('class', font)
  window.document.body.append(probe)
  const size = Number.parseFloat(window.getComputedStyle(probe).fontSize)
  probe.remove()
  if (Number.isNaN(size))
    throw new Error(`The style gives ${font} no font size`)
  sizes.set(font, size)

  return size
}
