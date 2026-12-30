import { execFile, spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import launch from 'launch-editor'
import type { Connect, Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

const TOOL = import.meta.dirname
const BASE = 'origin/HEAD'
const REPOSITORY = process.env['VIEWER_REPOSITORY']

function served(name: string, serve: (app: Connect.Server) => void): Plugin {
  return {
    name,
    configureServer: ({ middlewares }) => {
      serve(middlewares)
    },
    configurePreviewServer:
      ({ middlewares }) =>
      () => {
        serve(middlewares)
      },
  }
}

function structure(app: Connect.Server): void {
  app.use('/structure.json', (request, response) => {
    const asked = new URL(request.url ?? '', 'http://localhost').searchParams
    const head = asked.get('head')
    const run = spawn(
      'uv',
      [
        'run',
        '--quiet',
        'python',
        '-m',
        'structure',
        ...(REPOSITORY === undefined ? [] : [REPOSITORY]),
        '--base',
        asked.get('base') ?? BASE,
        ...(head === null ? [] : ['--head', head]),
      ],
      { cwd: TOOL, detached: true },
    )
    response.on('close', () => {
      if (run.pid !== undefined && run.exitCode === null) process.kill(-run.pid)
    })
    const out: Buffer[] = []
    const errors: Buffer[] = []
    run.stdout.on('data', (chunk: Buffer) => out.push(chunk))
    run.stderr.on('data', (chunk: Buffer) => errors.push(chunk))
    run.on('close', (status) => {
      response.statusCode = status === 0 ? 200 : 500
      response.setHeader(
        'content-type',
        status === 0 ? 'application/json' : 'text/plain; charset=utf-8',
      )
      response.end(Buffer.concat(status === 0 ? out : errors))
    })
  })
}

function files(app: Connect.Server): void {
  app.use('/file', (request, response) => {
    const asked = new URL(request.url ?? '', 'http://localhost').searchParams
    response.setHeader('content-type', 'text/plain; charset=utf-8')
    fileOf(asked.get('path') ?? '', asked.get('head')).then(
      (text) => {
        response.end(text)
      },
      (error: unknown) => {
        response.statusCode = 404
        response.end(error instanceof Error ? error.message : String(error))
      },
    )
  })
  app.use('/edit', (request, response) => {
    const asked = new URL(request.url ?? '', 'http://localhost').searchParams
    const line = Math.max(1, Math.trunc(Number(asked.get('line'))) || 1)
    pathOf(asked.get('path') ?? '').then(
      (file) => {
        const failures: string[] = []
        launch(`${file}:${String(line)}`, (_, reason) => {
          failures.push(reason ?? 'No editor was found to open it.')
        })
        response.statusCode = failures.length === 0 ? 204 : 500
        response.end(failures.join('\n'))
      },
      (error: unknown) => {
        response.statusCode = 404
        response.end(error instanceof Error ? error.message : String(error))
      },
    )
  })
}

async function fileOf(file: string, head: string | null): Promise<string> {
  if (head === null) return readFile(await pathOf(file), 'utf8')
  if (head.startsWith('-')) throw new Error(`${head} is not a revision`)

  return git(await topOf(file), 'show', `${head}:${file}`)
}

async function topOf(file: string): Promise<string> {
  if (
    file === '' ||
    file.startsWith('/') ||
    path.posix.normalize(file) !== file ||
    file.startsWith('../')
  )
    throw new Error(`${file} is not a file of the repository`)

  return REPOSITORY ?? (await git(TOOL, 'rev-parse', '--show-toplevel')).trim()
}

async function pathOf(file: string): Promise<string> {
  const top = await topOf(file)
  const listed = await git(
    top,
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude-standard',
    '--',
    file,
  )
  if (!listed.split('\0').includes(file))
    throw new Error(`${file} is not a file of the repository`)

  return path.join(top, file)
}

async function git(folder: string, ...command: string[]): Promise<string> {
  const { stdout } = await promisify(execFile)(
    'git',
    ['-C', folder, ...command],
    {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    },
  )

  return stdout
}

export default defineConfig({
  root: 'page',
  appType: 'mpa',
  plugins: [served('structure', structure), served('files', files)],
  build: { outDir: '../dist', emptyOutDir: true },
  test: { environment: 'happy-dom', setupFiles: ['avoid.setup.ts'] },
})
