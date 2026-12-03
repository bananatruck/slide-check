// The page must meet the contrast rules it checks slides against, and more: its text meets WCAG AAA.
// These pairs are every text and control colour in src/theme.css (the tokens both pages use) against the
// surfaces it is drawn on, in both colour schemes, and the fixed colours of the tags drawn on the slide
// pictures (src/render.ts).

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { contrastRatio, type Rgb } from '../src/contrast.ts'

const css = readFileSync(join(import.meta.dirname, '..', 'src', 'theme.css'), 'utf8')

function variables(block: string): Map<string, string> {
  return new Map([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1] as string, (m[2] as string).toLowerCase()]))
}

const rootBlock = /^:root\s*\{([^}]*)\}/m.exec(css)?.[1] ?? ''
const darkBlock = /@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
const light = variables(rootBlock)
const dark = new Map([...light, ...variables(darkBlock)])

function rgb(value: string): Rgb {
  return [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)) as unknown as Rgb
}

function ratio(theme: Map<string, string>, a: string, b: string): number {
  const ca = a.startsWith('#') ? a : theme.get(a)
  const cb = b.startsWith('#') ? b : theme.get(b)
  if (ca === undefined || cb === undefined) throw new Error(`unknown colour ${a} or ${b}`)
  return contrastRatio(rgb(ca), rgb(cb))
}

// [foreground, background]: text drawn on a surface needs 7:1 (WCAG AAA for body text).
const TEXT_PAIRS = [
  ['text', 'bg'], ['muted', 'bg'], ['text', 'surface'], ['muted', 'surface'], ['text', 'wash'], ['muted', 'wash'],
  ['accent-ink', 'bg'], ['accent-ink', 'surface'], ['accent-ink', 'wash'], ['bg', 'accent-ink'],
  ['on-accent', 'accent'], ['bg', 'text'], ['#ffffff', '#8a1159'], ['#8a1159', '#ffffff'],
] as const
// Control borders, the status bars and the focus outline need 3:1 against what they sit on.
const UI_PAIRS = [
  ['line', 'bg'], ['line', 'surface'], ['line', 'wash'], ['accent-ink', 'bg'], ['accent-ink', 'surface'], ['accent-ink', 'wash'],
  ['text', 'bg'], ['text', 'surface'], ['text', 'wash'],
] as const

describe('the page meets the contrast rules it checks', () => {
  it('reads both colour schemes from the style sheet', () => {
    expect(light.size).toBeGreaterThanOrEqual(7)
    expect(dark.get('bg')).toBe('#0e0d0c')
  })

  for (const [name, theme] of [['light', light], ['dark', dark]] as const) {
    it(`gives every text colour at least 7:1 in the ${name} scheme`, () => {
      const failing = TEXT_PAIRS.filter(([a, b]) => ratio(theme, a, b) < 7).map(([a, b]) => `${a} on ${b}: ${ratio(theme, a, b).toFixed(2)}`)
      expect(failing).toEqual([])
    })

    it(`gives control borders and the focus outline at least 3:1 in the ${name} scheme`, () => {
      const failing = UI_PAIRS.filter(([a, b]) => ratio(theme, a, b) < 3).map(([a, b]) => `${a} on ${b}: ${ratio(theme, a, b).toFixed(2)}`)
      expect(failing).toEqual([])
    })
  }
})
