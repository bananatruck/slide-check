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
      /** True when the background is a picture, a gradient or more than one colour: no single colour covers half the box, or a second colour is the background of a stretch of the line. */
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

interface Region {
  readonly background: Rgb
  /** The colour group of the background. */
  readonly backgroundKey: number
  readonly backgroundCount: number
  readonly total: number
  /** The text colour and its colour group, or null when no colour stands out. */
  readonly text: { readonly colour: Rgb; readonly key: number } | null
}

/**
 * Groups the pixels of one rectangle by colour; the most common is the background, and the common
 * colour that contrasts most with it is the text.
 *
 * When one exact colour covers at least half the rectangle, that colour is the background and its
 * pixels are taken out of their group before the text is chosen. Otherwise light text one or two
 * levels from a plain background, such as #f8f8f8 on white, would fall in the background's group and
 * be lost; text whose colour differs from the background always counts as ink.
 */
function readRegion(pixels: Uint8ClampedArray, width: number, x0: number, x1: number, y0: number, y1: number): Region | null {
  const groups = new Map<number, { count: number; r: number; g: number; b: number }>()
  const exact = new Map<number, number>()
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
      const full = (r << 16) | (g << 8) | b
      exact.set(full, (exact.get(full) ?? 0) + 1)
    }
  }
  const total = (x1 - x0) * (y1 - y0)
  if (total <= 0) return null
  let plain: { colour: number; count: number } | null = null
  for (const [colour, count] of exact) if (plain === null || count > plain.count) plain = { colour, count }
  let background: { key: number; count: number; colour: Rgb } | null = null
  if (plain !== null && plain.count * 2 >= total) {
    const r = plain.colour >> 16
    const g = (plain.colour >> 8) & 255
    const b = plain.colour & 255
    const key = ((r >> SHIFT) << 10) | ((g >> SHIFT) << 5) | (b >> SHIFT)
    const group = groups.get(key)
    if (group !== undefined) {
      const n = plain.count
      if (group.count === n) groups.delete(key)
      else groups.set(key, { count: group.count - n, r: group.r - n * r, g: group.g - n * g, b: group.b - n * b })
    }
    background = { key, count: plain.count, colour: [r, g, b] }
  }
  const colours = [...groups.entries()]
    .map(([key, g]) => ({ key, count: g.count, colour: [g.r / g.count, g.g / g.count, g.b / g.count].map(Math.round) as unknown as Rgb }))
    .sort((a, b) => b.count - a.count)
  if (background === null) {
    const top = colours.shift()
    if (top === undefined) return null
    background = top
  }
  const minInk = Math.max(2, total * MIN_INK_SHARE)
  let text: Region['text'] = null
  let best = 1
  for (const c of colours) {
    if (c.count < minInk) break
    const ratio = contrastRatio(c.colour, background.colour)
    if (ratio > best) {
      best = ratio
      text = { colour: c.colour, key: c.key }
    }
  }
  return { background: background.colour, backgroundKey: background.key, backgroundCount: background.count, total, text }
}

/**
 * True when the colour group of the text read from the band covers more than half of every piece of
 * the whole box height across a stretch at least one band height wide. Read over the whole height, a
 * glyph covers far less than half of any piece, even in a heavy title, because the top and bottom of
 * the box hold only ascenders and descenders; a second background, such as a banner the line runs
 * onto, fills the whole height. The colour is then a background and not the text.
 */
function coversStretch(pixels: Uint8ClampedArray, width: number, x0: number, x1: number, box: { y0: number; y1: number; band: number }, whole: Region & { text: { key: number } }): boolean {
  const piece = Math.max(2, Math.ceil(box.band / 2))
  let run = 0
  for (let px = x0; px + piece <= x1; px += piece) {
    const region = readRegion(pixels, width, px, px + piece, box.y0, box.y1)
    const covered = region !== null && region.backgroundKey === whole.text.key && region.backgroundKey !== whole.backgroundKey && region.backgroundCount * 2 > region.total
    run = covered ? run + 1 : 0
    if (run >= 2) return true
  }
  return false
}

/**
 * Estimates the text colour and the background colour inside a text box of a rendered slide.
 * The background is the most common colour; the text colour is, among the other common colours,
 * the one that contrasts most with it, which is the solid core of the glyphs rather than their
 * blended edges.
 *
 * When no colour covers half the box (a picture, a gradient, or a line that runs off a banner), or
 * when the colour picked as the text is itself the background of a stretch of the line wider than a
 * glyph stroke (a banner covering a fifth of the line), one reading of the whole box can take a second
 * background colour for the text. The line is then read in pieces about two band heights wide: the text colour is the one most pieces agree on, and the
 * ratio is the lowest between it and the background of any piece where it was found, so the part
 * of the line that is hardest to read decides.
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

  const whole = readRegion(pixels, width, x0, x1, y0, y1)
  if (whole === null) return { kind: 'empty' }
  const backgroundShare = whole.backgroundCount / whole.total
  if (backgroundShare >= 0.5) {
    if (whole.text === null) return { kind: 'no-ink', background: whole.background }
    if (!coversStretch(pixels, width, x0, x1, { y0: boxTop, y1: boxBottom, band: y1 - y0 }, { ...whole, text: whole.text })) {
      return { kind: 'measured', text: whole.text.colour, background: whole.background, ratio: contrastRatio(whole.text.colour, whole.background), backgroundShare, busyBackground: false }
    }
  }

  const step = Math.max(1, 2 * (y1 - y0))
  const pieces: Region[] = []
  for (let px = x0; px < x1; px += step) {
    const piece = readRegion(pixels, width, px, Math.min(x1, px + step), y0, y1)
    if (piece !== null) pieces.push(piece)
  }
  const votes = new Map<number, number>()
  for (const p of pieces) if (p.text !== null) votes.set(p.text.key, (votes.get(p.text.key) ?? 0) + 1)
  const winner = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]
  if (winner === undefined) {
    if (whole.text === null) return { kind: 'no-ink', background: whole.background }
    return { kind: 'measured', text: whole.text.colour, background: whole.background, ratio: contrastRatio(whole.text.colour, whole.background), backgroundShare, busyBackground: true }
  }
  let worst: { text: Rgb; background: Rgb; ratio: number } | null = null
  for (const p of pieces) {
    if (p.text?.key !== winner[0]) continue
    const ratio = contrastRatio(p.text.colour, p.background)
    if (worst === null || ratio < worst.ratio) worst = { text: p.text.colour, background: p.background, ratio }
  }
  if (worst === null) return { kind: 'no-ink', background: whole.background }
  return { kind: 'measured', ...worst, backgroundShare, busyBackground: true }
}
