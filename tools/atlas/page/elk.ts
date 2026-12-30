import Elk, { type ELK, type ElkNode } from 'elkjs/lib/elk-api'
import worker from 'elkjs/lib/elk-worker.min.js?url'
import type { Layouts } from './layout.ts'

type Laid<T extends ElkNode> = ReturnType<typeof elk.layout<T>>

const LAYOUTS = 'atlas.layouts'
const NEWEST = 40

const workers = new Map<string, ELK>()

export const elk: Layouts = { layout: kept }

async function kept<T extends ElkNode>(graph: T): Laid<T> {
  if (!('caches' in window)) return laid(graph)
  const layouts = await caches.open(LAYOUTS)
  const key = `/${LAYOUTS}/${await digest(worker + JSON.stringify(graph))}`
  const known = await layouts.match(key)
  if (known !== undefined) return known.json() as Laid<T>
  const fresh = await laid(graph)
  await layouts.put(key, Response.json(fresh))
  const old = (await layouts.keys()).slice(0, -NEWEST)
  await Promise.all(old.map((each) => layouts.delete(each)))

  return fresh
}

function laid<T extends ElkNode>(graph: T): Laid<T> {
  const program = graph.children?.[0]?.id ?? graph.id
  const own =
    workers.get(program) ?? new Elk({ workerFactory: () => new Worker(worker) })
  workers.set(program, own)

  return own.layout(graph)
}

async function digest(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text),
  )

  return new Uint8Array(bytes).toHex()
}
