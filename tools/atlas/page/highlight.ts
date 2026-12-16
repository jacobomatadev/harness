import {
  createHighlighterCore,
  type HighlighterCore,
  type ThemeRegistration,
} from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import dark from './dark-2026.json'
import type { Token } from './editor.ts'

const LANGUAGES: Readonly<Record<string, string>> = {
  py: 'python',
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'jsx',
  json: 'json',
  toml: 'toml',
  cfg: 'ini',
}

const ITALIC = 1

const theme: ThemeRegistration = { ...dark, type: 'dark' }
const FOREGROUND = dark.colors['editor.foreground']

let highlighter: Promise<HighlighterCore> | null = null

export async function tokensOf(
  text: string,
  extension: string,
): Promise<Token[][]> {
  highlighter ??= createHighlighterCore({
    themes: [theme],
    langs: [
      import('shiki/langs/python.mjs'),
      import('shiki/langs/typescript.mjs'),
      import('shiki/langs/tsx.mjs'),
      import('shiki/langs/javascript.mjs'),
      import('shiki/langs/jsx.mjs'),
      import('shiki/langs/json.mjs'),
      import('shiki/langs/toml.mjs'),
      import('shiki/langs/ini.mjs'),
    ],
    engine: createJavaScriptRegexEngine(),
  })
  const lines = (await highlighter).codeToTokensBase(text, {
    lang: LANGUAGES[extension] ?? 'text',
    theme: dark.name,
  })

  return lines.map((line) =>
    line.map((token) => ({
      content: token.content,
      color: token.color ?? FOREGROUND,
      isItalic: ((token.fontStyle ?? 0) & ITALIC) === ITALIC,
    })),
  )
}
