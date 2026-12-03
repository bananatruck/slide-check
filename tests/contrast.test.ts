import { describe, expect, it } from 'vitest'
import { contrastRatio, estimateTextColours, hex, relativeLuminance, type Rgb } from '../src/contrast.ts'

describe('WCAG contrast formula', () => {
  it('gives 21:1 for black on white and 1:1 for equal colours', () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5)
    expect(contrastRatio([119, 119, 119], [119, 119, 119])).toBe(1)
  })

  it('is symmetric', () => {
    expect(contrastRatio([16, 32, 64], [232, 238, 245])).toBeCloseTo(contrastRatio([232, 238, 245], [16, 32, 64]), 10)
  })

  it('matches published reference pairs', () => {
    // #767676 on white is the well-known lightest grey that passes 4.5:1 (4.54:1).
    expect(contrastRatio([0x76, 0x76, 0x76], [255, 255, 255])).toBeCloseTo(4.54, 2)
    // #777777 on white fails (4.48:1).
    expect(contrastRatio([0x77, 0x77, 0x77], [255, 255, 255])).toBeCloseTo(4.48, 2)
  })

  it('uses the sRGB linearisation with the 0.04045 knee', () => {
    expect(relativeLuminance([10, 10, 10])).toBeCloseTo(10 / 255 / 12.92, 10)
    expect(relativeLuminance([255, 0, 0])).toBeCloseTo(0.2126, 10)
  })

  it('formats colours as hex', () => {
    expect(hex([245, 208, 0])).toBe('#f5d000')
  })
})

function canvas(width: number, height: number, fill: Rgb): Uint8ClampedArray {
  const px = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i += 1) px.set([...fill, 255], i * 4)
  return px
}

function paint(px: Uint8ClampedArray, width: number, x0: number, y0: number, w: number, h: number, c: Rgb): void {
  for (let y = y0; y < y0 + h; y += 1) for (let x = x0; x < x0 + w; x += 1) px.set([...c, 255], (y * width + x) * 4)
}

describe('estimating text and background colour from pixels', () => {
  const W = 100
  const H = 40
  const box = { x0: 0, y0: 0, x1: W, y1: H }

  it('finds solid ink on a plain background', () => {
    const px = canvas(W, H, [255, 255, 255])
    for (let i = 0; i < 8; i += 1) paint(px, W, 5 + i * 12, 8, 4, 24, [180, 180, 180])
    const sample = estimateTextColours(px, W, H, box)
    expect(sample.kind).toBe('measured')
    if (sample.kind !== 'measured') return
    expect(sample.background).toEqual([255, 255, 255])
    expect(sample.text).toEqual([180, 180, 180])
    expect(sample.ratio).toBeCloseTo(contrastRatio([180, 180, 180], [255, 255, 255]), 5)
    expect(sample.busyBackground).toBe(false)
  })

  it('takes the glyph core, not the anti-aliased edge, as the text colour', () => {
    const px = canvas(W, H, [255, 255, 255])
    for (let i = 0; i < 8; i += 1) {
      paint(px, W, 4 + i * 12, 8, 6, 24, [200, 200, 200]) // soft edge
      paint(px, W, 5 + i * 12, 8, 4, 24, [26, 26, 26]) // core
    }
    const sample = estimateTextColours(px, W, H, box)
    expect(sample.kind === 'measured' && sample.text).toEqual([26, 26, 26])
  })

  it('reads light text on a dark background', () => {
    const px = canvas(W, H, [16, 32, 64])
    for (let i = 0; i < 8; i += 1) paint(px, W, 5 + i * 12, 8, 4, 24, [232, 238, 245])
    const sample = estimateTextColours(px, W, H, box)
    expect(sample.kind === 'measured' && sample.background).toEqual([16, 32, 64])
    expect(sample.kind === 'measured' && sample.text).toEqual([232, 238, 245])
  })

  it('only looks inside the box and clamps it to the image', () => {
    const px = canvas(W, H, [255, 255, 255])
    paint(px, W, 0, 0, 50, H, [0, 0, 0])
    const left = estimateTextColours(px, W, H, { x0: 60, y0: -10, x1: 200, y1: 80 })
    expect(left.kind).toBe('no-ink')
  })

  it('reads the text colour from the middle of the line, so an underline or a rule along the box edge is not taken for the text', () => {
    const px = canvas(W, H, [255, 255, 255])
    for (let i = 0; i < 8; i += 1) paint(px, W, 5 + i * 12, 8, 4, 24, [187, 187, 187])
    paint(px, W, 0, 36, W, 4, [16, 16, 16]) // a dark rule under the line, 10% of the box
    const sample = estimateTextColours(px, W, H, box)
    expect(sample.kind === 'measured' && sample.text).toEqual([187, 187, 187])
    expect(sample.kind === 'measured' && sample.ratio).toBeCloseTo(1.92, 2)
  })

  it('measures light text whose colour is close to the background instead of calling it no ink', () => {
    // #f8f8f8 and white fall in the same colour group of 8 levels per channel, and #f0f0f0 does not;
    // both are visible text and both get a ratio. By hand: #f8f8f8 on white is 1.062:1, #f0f0f0 1.140:1.
    for (const [grey, expected] of [[248, 1.062], [240, 1.14]] as const) {
      const px = canvas(W, H, [255, 255, 255])
      for (let i = 0; i < 8; i += 1) paint(px, W, 5 + i * 12, 8, 4, 24, [grey, grey, grey])
      const sample = estimateTextColours(px, W, H, box)
      expect(sample.kind).toBe('measured')
      if (sample.kind !== 'measured') return
      expect(sample.text).toEqual([grey, grey, grey])
      expect(sample.background).toEqual([255, 255, 255])
      expect(sample.ratio).toBeCloseTo(expected, 3)
      expect(sample.busyBackground).toBe(false)
    }
  })

  it('says when no ink can be seen in the box', () => {
    const px = canvas(W, H, [255, 255, 255])
    expect(estimateTextColours(px, W, H, box).kind).toBe('no-ink')
  })

  it('flags a busy background when no single colour covers half the box', () => {
    const px = canvas(W, H, [255, 255, 255])
    for (let x = 0; x < W; x += 1) paint(px, W, x, 0, 1, H, [100 + x, 120, 200 - x]) // a gradient
    for (let i = 0; i < 8; i += 1) paint(px, W, 5 + i * 12, 8, 4, 24, [0, 0, 0])
    const sample = estimateTextColours(px, W, H, box)
    expect(sample.kind === 'measured' && sample.busyBackground).toBe(true)
  })

  it('does not take a second background colour for the text, and reports the background the text contrasts least with', () => {
    // Grey text across a line whose left half is white and right half navy, like a title that runs
    // off a banner. By hand: #888888 on white is 3.54:1 and on navy 4.52:1.
    const grey: Rgb = [0x88, 0x88, 0x88]
    for (const [left, right] of [[[255, 255, 255], [0, 0, 128]], [[0, 0, 128], [255, 255, 255]]] as [Rgb, Rgb][]) {
      const px = canvas(W, H, left)
      paint(px, W, 55, 0, 45, H, right)
      for (let i = 0; i < 8; i += 1) paint(px, W, 3 + i * 12, 8, 3, 24, grey)
      const sample = estimateTextColours(px, W, H, box)
      expect(sample.kind === 'measured' && sample.text).toEqual(grey)
      expect(sample.kind === 'measured' && sample.background).toEqual([255, 255, 255])
      expect(sample.kind === 'measured' && sample.ratio).toBeCloseTo(3.54, 2)
    }
  })

  it('does not take a second background for the text when it covers a fifth of the line and the first covers more than half', () => {
    // Grey text across a line that is 80% white and 20% navy. White still covers more than half of the
    // box, and navy contrasts most with white, so a single reading of the whole box takes navy for the
    // text at 16.01:1. By hand: #888888 on white is 3.54:1, on navy 4.52:1, so the line's lowest is 3.54:1.
    const grey: Rgb = [0x88, 0x88, 0x88]
    const white: Rgb = [255, 255, 255]
    const navy: Rgb = [0, 0, 128]
    for (const navyAt of [0, 80]) {
      const px = canvas(W, H, white)
      paint(px, W, navyAt, 0, 20, H, navy)
      for (let i = 0; i < 8; i += 1) paint(px, W, 3 + i * 12, 8, 3, 24, grey)
      const sample = estimateTextColours(px, W, H, box)
      expect(sample.kind).toBe('measured')
      if (sample.kind !== 'measured') return
      expect(sample.backgroundShare).toBeGreaterThan(0.5)
      expect(sample.text).toEqual(grey)
      expect(sample.background).toEqual(white)
      expect(sample.ratio).toBeCloseTo(3.54, 2)
      expect(sample.busyBackground).toBe(true)
    }
  })

  it('keeps the plain reading for heavy text on one background colour', () => {
    // Three close strokes, like a bold "m" in a large title, cover more than half of the middle band
    // across a band height, yet they are glyphs: over the whole height of the box white is the
    // background everywhere. By hand: #777777 on white is 4.48:1.
    const px = canvas(W, H, [255, 255, 255])
    for (const at of [1, 41, 81]) for (const dx of [0, 7, 14]) paint(px, W, at + dx, 12, 5, 16, [0x77, 0x77, 0x77])
    const sample = estimateTextColours(px, W, H, box)
    expect(sample.kind === 'measured' && sample.busyBackground).toBe(false)
    expect(sample.kind === 'measured' && sample.ratio).toBeCloseTo(4.48, 2)
  })

  it('returns empty for a box with no pixels', () => {
    const px = canvas(W, H, [255, 255, 255])
    expect(estimateTextColours(px, W, H, { x0: 10, y0: 10, x1: 10, y1: 30 }).kind).toBe('empty')
  })
})
