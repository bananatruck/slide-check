import { describe, expect, it } from 'vitest'
import { placeBadge, scaledSize } from '../src/render.ts'

describe('canvas sizes for the slide picture', () => {
  it('scales to the target width and keeps the shape', () => {
    expect(scaledSize(2000, 1125, 800, 1600)).toEqual({ width: 800, height: 450, scaleX: 0.4, scaleY: 0.4 })
  })

  it('never gives a side of zero pixels, which a canvas cannot be drawn from', () => {
    // A 3000 by 1 point page renders at 2000 by 1 pixels; at 800 wide its height would round to 0.
    expect(scaledSize(2000, 1, 800, 1600)).toEqual({ width: 800, height: 1, scaleX: 0.4, scaleY: 1 })
  })

  it('gives the scale each axis is actually drawn at, so boxes drawn over the picture land on their text', () => {
    // A 2000 by 3 pixel slide becomes 800 by 1: x shrinks by 0.4, y by 1/3. A finding at x = 1500 is at 600.
    const size = scaledSize(2000, 3, 800, 1600)
    expect(size).toEqual({ width: 800, height: 1, scaleX: 0.4, scaleY: 1 / 3 })
    expect(1500 * size.scaleX).toBe(600)
  })

  it('keeps a very tall page within the height limit instead of making a canvas too large to draw', () => {
    expect(scaledSize(1, 2000, 800, 1600)).toEqual({ width: 1, height: 1600, scaleX: 1, scaleY: 0.8 })
  })
})

describe('numbered badge placement', () => {
  const W = 800
  const H = 450

  it('keeps a badge where it was asked for when the spot is free', () => {
    expect(placeBadge([], 100, 50, 34, 34, W, H)).toEqual({ x: 100, y: 50 })
  })

  it('moves a second badge at the right edge to the left instead of over the first', () => {
    const first = placeBadge([], 790, 50, 34, 34, W, H)
    expect(first).toEqual({ x: 766, y: 50 })
    const second = placeBadge([{ ...first, w: 34, h: 34 }], 790, 50, 34, 34, W, H)
    expect(second).toEqual({ x: 728, y: 50 })
  })

  it('uses the next row when the whole row is taken', () => {
    const row = Array.from({ length: 21 }, (_, i) => ({ x: i * 38, y: 0, w: 34, h: 34 }))
    expect(placeBadge(row, 0, 0, 34, 34, W, H)).toEqual({ x: 0, y: 38 })
  })
})
