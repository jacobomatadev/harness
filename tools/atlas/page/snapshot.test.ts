import ELK from 'elkjs/lib/elk.bundled.js'
import { describe, expect, it } from 'vitest'
import { app, backend, code } from './sample.ts'
import { Code, LENSES } from './scene.ts'
import { snapshot } from './snapshot.ts'
import { START } from './view.ts'

const measure = (text: string) => text.length * 7

const STYLESHEET = `
  :root { --ink: #111111; }
  @media (prefers-color-scheme: dark) { :root { --ink: #eeeeee; } }
  [data-mode='dark'] { color-scheme: dark; }
  .box .body { fill: white; }
  .title { font: 600 13px var(--sans); }
  .box:hover .body { stroke: blue; }
  .lens-map .box .body { stroke: green; }
  .inspector { width: 300px; }
  body { overflow: hidden; }
  @media (max-width: 600px) { .inspector { width: 100%; } }
`

async function snapshotOf(focus: readonly string[] = []): Promise<Document> {
  return new DOMParser().parseFromString(
    await snapshot(code, START, STYLESHEET, new ELK(), measure, focus),
    'image/svg+xml',
  )
}

function sizeOf(page: Document): number[] {
  const canvas = page.documentElement

  return [
    ...(canvas.getAttribute('viewBox') ?? '').split(' ').slice(2).map(Number),
    Number(canvas.getAttribute('width')),
    Number(canvas.getAttribute('height')),
  ]
}

describe('the snapshot', () => {
  it('is the drawn map alone, as one SVG that frames itself', async () => {
    const page = await snapshotOf()
    const canvas = page.documentElement

    expect(canvas.localName).toBe('svg')
    expect(canvas.getAttribute('viewBox')).toMatch(/^-?\d+ -?\d+ \d+ \d+$/)
    expect(
      [...page.querySelectorAll('.box .title')].map(
        (title) => title.textContent,
      ),
    ).toContain('core')
    expect(canvas.outerHTML).not.toContain('<!--')
  })

  it('carries the style the drawing uses and none of the page around it', async () => {
    const style = (await snapshotOf()).querySelector('svg > style')?.textContent

    expect(style).toContain('--ink: #111111')
    expect(style).toContain('font: 600 13px var(--sans)')
    expect(style).toContain('prefers-color-scheme: dark')
    expect(style).toContain("[data-mode='dark']")
    expect(style).toContain('.box:hover .body')
    expect(style).toContain('.lens-map .box .body')
    expect(style).not.toContain('.inspector')
    expect(style).not.toContain('overflow')
  })

  it('says its own size, so a host that sizes by it draws it whole', async () => {
    const [width, height, ownWidth, ownHeight] = sizeOf(await snapshotOf())

    expect([ownWidth, ownHeight]).toEqual([width, height])
  })

  it('frames only the modules asked for', async () => {
    const [whole] = sizeOf(await snapshotOf())
    const [framed, , ownWidth] = sizeOf(await snapshotOf(['b:src.core']))

    expect(framed).toBeLessThan(whole ?? 0)
    expect(ownWidth).toBe(framed)
    await expect(snapshotOf(['b:nowhere'])).rejects.toThrow('b:nowhere')
  })

  it('draws nothing of what falls outside the frame', async () => {
    const titles = [
      ...(await snapshotOf(['b:src.core'])).querySelectorAll('.title'),
    ].map((title) => title.textContent)

    expect(titles).toEqual(['core'])
  })

  it('frames what changed when nothing is asked', async () => {
    const changed = new Code({
      programs: [
        {
          ...backend,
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
    })
    const view = {
      ...START,
      lens: 'changes' as const,
      expanded: LENSES.changes.opens(changed),
    }
    const titles = [
      ...new DOMParser()
        .parseFromString(
          await snapshot(changed, view, STYLESHEET, new ELK(), measure),
          'image/svg+xml',
        )
        .querySelectorAll('.title'),
    ].map((title) => title.textContent)

    expect(titles).toContain('books')
    expect(titles).not.toContain('catalog')
  })
})
