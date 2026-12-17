import { svg, type SVGTemplateResult } from 'lit-html'

function icon(path: SVGTemplateResult): SVGTemplateResult {
  return svg`<svg class="icon" viewBox="0 0 16 16" aria-hidden="true">${path}</svg>`
}

export const CHECK = icon(svg`<path d="M3.5 8.5l3 3 6-7" />`)

export const CLOSE = icon(svg`<path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />`)

export const EDIT = icon(
  svg`<path d="M9 3h4v4M13 3L7.5 8.5M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3" />`,
)

export const FIT = icon(
  svg`<path d="M2.5 6V4a1.5 1.5 0 0 1 1.5-1.5h2M10 2.5h2A1.5 1.5 0 0 1 13.5 4v2M13.5 10v2a1.5 1.5 0 0 1-1.5 1.5h-2M6 13.5H4A1.5 1.5 0 0 1 2.5 12v-2" />`,
)

export const EXPAND = icon(svg`<path d="M5 6l3-3 3 3M5 10l3 3 3-3" />`)

export const COLLAPSE = icon(svg`<path d="M5 3l3 3 3-3M5 13l3-3 3 3" />`)

export const REFRESH = icon(
  svg`<path d="M13.25 8A5.25 5.25 0 1 1 11.7 4.3M13.25 2.5v3h-3" />`,
)

export const HELP = icon(
  svg`<circle cx="8" cy="8" r="5.75" /><path d="M6.4 6.5a1.65 1.65 0 1 1 2.3 1.5c-.45.2-.7.55-.7 1v.35M8 11.1v.05" />`,
)
