import type { ELK } from 'elkjs/lib/elk-api'
import { render } from 'lit-html'
import { PurgeCSS, type ExtractorResultDetailed } from 'purgecss'
import { canvasClassOf, drawing } from './draw.ts'
import {
  loudArea,
  placed,
  type Area,
  type Measure,
  type Placed,
} from './layout.ts'
import { fadedRoots, LENSES, sceneOf, type Code } from './scene.ts'
import type { View } from './view.ts'

const MARGIN = 8
const SVG = 'http://www.w3.org/2000/svg'
const THEME = 'data-mode'
const KEPT_IN_TEXT = new Set(['text', 'tspan'])

export async function snapshot(
  code: Code,
  view: View,
  stylesheet: string,
  elk: ELK,
  measure: Measure,
  focus: readonly string[] = [],
): Promise<string> {
  const placement = await placed(sceneOf(code, view), elk, measure, {
    isNested: LENSES[view.lens].hasNestedModules,
    isStacked: false,
  })
  const area =
    focus.length === 0
      ? loudArea(placement, fadedRoots(code, view.lens))
      : boundsOf(placement, focus)
  const frame =
    area === null
      ? framed({ x: 0, y: 0, width: placement.width, height: placement.height })
      : framed(area)
  const canvas = document.createElementNS(SVG, 'svg')
  canvas.setAttribute('xmlns', SVG)
  canvas.setAttribute('class', canvasClassOf(view))
  canvas.setAttribute(
    'viewBox',
    [frame.x, frame.y, frame.width, frame.height].join(' '),
  )
  canvas.setAttribute('width', String(frame.width))
  canvas.setAttribute('height', String(frame.height))
  canvas.setAttribute('style', 'height: auto; cursor: default')
  render(
    drawing(
      area === null ? placement : within(placement, frame),
      view,
      () => undefined,
    ),
    canvas,
  )
  stripped(canvas)
  const style = document.createElementNS(SVG, 'style')
  style.textContent = await usedStyle(stylesheet, canvas)
  canvas.prepend(style)

  return canvas.outerHTML
}

function stripped(node: Node): void {
  for (const child of [...node.childNodes]) {
    const isBlank =
      child.nodeType === Node.TEXT_NODE &&
      child.textContent?.trim() === '' &&
      !KEPT_IN_TEXT.has(node.nodeName)
    if (child.nodeType === Node.COMMENT_NODE || isBlank) child.remove()
    else stripped(child)
  }
}

async function usedStyle(
  stylesheet: string,
  canvas: SVGSVGElement,
): Promise<string> {
  const [purged] = await new PurgeCSS().purge({
    content: [{ raw: '', extension: 'svg' }],
    css: [{ raw: stylesheet }],
    extractors: [{ extensions: ['svg'], extractor: () => drawnIn(canvas) }],
    dynamicAttributes: [THEME],
  })
  if (purged === undefined) throw new Error('PurgeCSS gave back no style')

  return purged.css
}

function drawnIn(canvas: SVGSVGElement): ExtractorResultDetailed {
  const elements = [canvas, ...canvas.querySelectorAll('*')]
  const attributes = elements.flatMap((element) => [...element.attributes])

  return {
    tags: elements.map((element) => element.localName),
    classes: elements.flatMap((element) => [...element.classList]),
    ids: elements.map((element) => element.id).filter((id) => id !== ''),
    attributes: {
      names: attributes.map((attribute) => attribute.name),
      values: attributes.map((attribute) => attribute.value),
    },
    undetermined: [],
  }
}

function boundsOf(placement: Placed, focus: readonly string[]): Area {
  const boxes = focus.map((id) => {
    const box = placement.boxes.find((each) => each.node.id === id)
    if (box === undefined)
      throw new Error(`Nothing drawn is called ${id} in this lens`)

    return box
  })
  const x = Math.min(...boxes.map((box) => box.x))
  const y = Math.min(...boxes.map((box) => box.y))

  return {
    x,
    y,
    width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
    height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
  }
}

function framed({ x, y, width, height }: Area): Area {
  return {
    x: Math.floor(x) - MARGIN,
    y: Math.floor(y) - MARGIN,
    width: Math.ceil(width) + 2 * MARGIN,
    height: Math.ceil(height) + 2 * MARGIN,
  }
}

function within(placement: Placed, frame: Area): Placed {
  const boxes = placement.boxes.filter(
    (box) =>
      box.x >= frame.x &&
      box.y >= frame.y &&
      box.x + box.width <= frame.x + frame.width &&
      box.y + box.height <= frame.y + frame.height,
  )
  const kept = new Set(boxes.map((box) => box.node.id))

  return {
    ...placement,
    boxes,
    lines: placement.lines.filter(
      (line) => kept.has(line.arrow.from) && kept.has(line.arrow.to),
    ),
    bands: [],
  }
}
