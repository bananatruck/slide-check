// Procedural pictures for the sample decks: a bar chart and a picture of words.
// Nothing here is a real photo or anyone's real slide.

import type { Raster, Rgb } from './pdf-writer.ts'

function blank(width: number, height: number, fill: Rgb): Uint8Array {
  const rgb = new Uint8Array(width * height * 3)
  for (let i = 0; i < width * height; i += 1) rgb.set(fill, i * 3)
  return rgb
}

function fillRect(rgb: Uint8Array, width: number, x: number, y: number, w: number, h: number, c: Rgb): void {
  for (let row = y; row < y + h; row += 1) {
    for (let col = x; col < x + w; col += 1) rgb.set(c, (row * width + col) * 3)
  }
}

/** A bar chart with one bar per value (0 to 100), on white, with a dark baseline. */
export function barChart(values: readonly number[], bar: Rgb): Raster {
  const width = 300
  const height = 180
  const rgb = blank(width, height, [255, 255, 255])
  const baseline = height - 12
  const slot = Math.floor((width - 20) / values.length)
  values.forEach((value, i) => {
    const h = Math.max(2, Math.round(((baseline - 10) * value) / 100))
    fillRect(rgb, width, 10 + i * slot + 12, baseline - h, slot - 24, h, bar)
  })
  fillRect(rgb, width, 6, baseline, width - 12, 2, [30, 30, 30])
  return { width, height, rgb }
}

/** A gentle wave stripe, used as decoration. */
export function waveStripe(c: Rgb): Raster {
  const width = 240
  const height = 24
  const rgb = blank(width, height, [255, 255, 255])
  for (let x = 0; x < width; x += 1) {
    const y = Math.round(11 + 7 * Math.sin((x / width) * Math.PI * 4))
    fillRect(rgb, width, x, y, 1, 4, c)
  }
  return { width, height, rgb }
}

// A 5 by 7 pixel font, only the characters the sample uses.
const GLYPHS: Record<string, readonly string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '?': ['01110', '10001', '00001', '00010', '00100', '00000', '00100'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
}

/** Words drawn as pixels, one line per entry, so a PDF holding this picture has no text layer for them. */
export function pictureOfWords(lines: readonly string[], ink: Rgb, paper: Rgb, scale: number): Raster {
  const longest = Math.max(...lines.map((l) => l.length))
  const width = (longest * 6 + 2) * scale
  const height = (lines.length * 10 + 2) * scale
  const rgb = blank(width, height, paper)
  lines.forEach((line, row) => {
    for (let col = 0; col < line.length; col += 1) {
      const ch = line.charAt(col)
      const glyph = GLYPHS[ch]
      if (glyph === undefined) throw new Error(`No pixel glyph for ${JSON.stringify(ch)}`)
      glyph.forEach((bits, gy) => {
        for (let gx = 0; gx < bits.length; gx += 1) {
          if (bits.charAt(gx) === '1') fillRect(rgb, width, (1 + col * 6 + gx) * scale, (1 + row * 10 + gy) * scale, scale, scale, ink)
        }
      })
    }
  })
  return { width, height, rgb }
}
