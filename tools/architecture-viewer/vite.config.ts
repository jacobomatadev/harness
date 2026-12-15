import { spawn } from 'node:child_process'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

const TOOL = import.meta.dirname
const BASE = 'origin/HEAD'
const REPOSITORY = process.env['VIEWER_REPOSITORY']

function structure(): Plugin {
  return {
    name: 'structure',
    configureServer(server) {
      server.middlewares.use('/structure.json', (request, response) => {
        const asked = new URL(request.url ?? '', 'http://localhost')
          .searchParams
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
          { cwd: TOOL },
        )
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
    },
  }
}

export default defineConfig({
  root: 'page',
  plugins: [structure()],
  test: { environment: 'happy-dom', setupFiles: ['avoid.setup.ts'] },
})
