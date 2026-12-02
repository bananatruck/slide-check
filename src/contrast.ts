// The WCAG 2 contrast ratio, and an estimate of text and background colour from rendered pixels.

export type Rgb = readonly [number, number, number]

/** A rectangle in pixel or point space, origin top left, y growing downwards. */
export interface Rect {
  readonly x0: number
  readonly y0: number
  readonly x1: number
  readonly y1: number
}

function channel(value: number): number {
  const c = value / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** Relative luminance as WCAG 2 defines it for sRGB. */
export function relativeLuminance(c: Rgb): number {
  return 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2])
}

/** WCAG 2 contrast ratio, from 1 to 21. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

export function hex(c: Rgb): string {
  return `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
}

export type ColourSample =
  | { readonly kind: 'empty' }
  | { readonly kind: 'no-ink'; readonly background: Rgb }
  | {
      readonly kind: 'measured'
      readonly text: Rgb
      readonly background: Rgb
      readonly ratio: number
      /** Share of the box covered by the background colour, 0 to 1. */
      readonly backgroundShare: number
      /** True when no single colour covers half the box, so the background is a picture or gradient. */
      readonly busyBackground: boolean
    }

// Colours are grouped in steps of 8 per channel, so gradients and dithering form a few groups;
// each group reports the mean of its pixels, so a flat colour is reported exactly.
const SHIFT = 3
// A colour must cover at least this share of the box to count as ink. Anti-aliased edges and
// stray pixels fall below it.
const MIN_INK_SHARE = 0.02
// Share of the box height left out at the top and at the bottom.
const BAND_TRIM = 0.25

/**
 * Estimates the text colour and the background colour inside a text box of a rendered slide.
 * The background is the most common colour; the text colour is, among the other common colours,
 * the one that contrasts most with it, which is the solid core of the glyphs rather than their
 * blended edges.
 */
export function estimateTextColours(pixels: Uint8ClampedArray, width: number, height: number, box: Rect): ColourSample {
  const x0 = Math.max(0, Math.floor(box.x0))
  const x1 = Math.min(width, Math.ceil(box.x1))
  // Only the middle half of the line is read: it holds the body of the letters, while an underline,
  // a table rule or the edge of the next line sits along the top or bottom of the box.
  const boxTop = Math.max(0, Math.floor(box.y0))
  const boxBottom = Math.min(height, Math.ceil(box.y1))
  const trim = Math.floor((boxBottom - boxTop) * BAND_TRIM)
  const y0 = boxTop + trim
  const y1 = boxBottom - trim
  if (x1 <= x0 || y1 <= y0) return { kind: 'empty' }

  const groups = new Map<number, { count: number; r: number; g: number; b: number }>()
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const i = (y * width + x) * 4
      const r = pixels[i] ?? 0
      const g = pixels[i + 1] ?? 0
      const b = pixels[i + 2] ?? 0
      const key = ((r >> SHIFT) << 10) | ((g >> SHIFT) << 5) | (b >> SHIFT)
      const group = groups.get(key)
      if (group === undefined) groups.set(key, { count: 1, r, g, b })
      else {
        group.count += 1
        group.r += r
        group.g += g
        group.b += b
      }
    }
  }
  const total = (x1 - x0) * (y1 - y0)
  const colours = [...groups.values()]
    .map((g) => ({ count: g.count, colour: [g.r / g.count, g.g / g.count, g.b / g.count].map(Math.round) as unknown as Rgb }))
    .sort((a, b) => b.count - a.count)
  const top = colours[0]
  if (top === undefined) return { kind: 'empty' }
  const background = top.colour
  const minInk = Math.max(2, total * MIN_INK_SHARE)
  let text: Rgb | undefined
  let best = 1
  for (const c of colours.slice(1)) {
    if (c.count < minInk) break
    const ratio = contrastRatio(c.colour, background)
    if (ratio > best) {
      best = ratio
      text = c.colour
    }
  }
  if (text === undefined) return { kind: 'no-ink', background }
  const backgroundShare = top.count / total
  return { kind: 'measured', text, background, ratio: best, backgroundShare, busyBackground: backgroundShare < 0.5 }
}
