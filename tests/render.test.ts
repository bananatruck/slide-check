import { describe, expect, it } from 'vitest'
import { BADGE_HEIGHT, layoutTags, scaledSize, thumbnailCanvasSize } from '../src/render.ts'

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

describe('tag placement beside a finding\'s box', () => {
  const W = 800
  const H = 450
  const box = { x0: 100, y0: 100, x1: 300, y1: 140 }
  const one = (text: { x0: number; y0: number; x1: number; y1: number }[] = [], width = W, height = H, b = box) => layoutTags([{ box: b, width: 80 }], text, [], 40, width, height)[0]

  it('puts a tag above the box at its left when nothing is there', () => {
    expect(one()).toEqual({ x: 100, y: 60, w: 80, h: 40 })
  })

  it('moves below the box when text is above it, then to the right end, then beside it', () => {
    expect(one([{ x0: 90, y0: 70, x1: 200, y1: 95 }])).toEqual({ x: 100, y: 140, w: 80, h: 40 })
    expect(one([{ x0: 90, y0: 70, x1: 200, y1: 95 }, { x0: 90, y0: 145, x1: 200, y1: 170 }])).toEqual({ x: 220, y: 60, w: 80, h: 40 })
    const above = { x0: 0, y0: 70, x1: 800, y1: 95 }
    const below = { x0: 0, y0: 145, x1: 800, y1: 170 }
    expect(one([above, below])).toEqual({ x: 300, y: 100, w: 80, h: 40 })
  })

  it('never puts a second tag over the first', () => {
    const [first, second] = layoutTags([{ box, width: 80 }, { box, width: 80 }], [], [], 40, W, H)
    expect(first).toEqual({ x: 100, y: 60, w: 80, h: 40 })
    expect(second).toEqual({ x: 100, y: 140, w: 80, h: 40 })
  })

  it('stays inside the picture, and touching its box, at the edges', () => {
    // A box in the top right corner: above is off the picture, so the tag goes below.
    expect(one([], W, H, { x0: 750, y0: 0, x1: 800, y1: 30 })).toEqual({ x: 720, y: 30, w: 80, h: 40 })
  })

  it('covers as little text as it can when every spot touching the box covers some, and still touches the box', () => {
    const everywhere = [{ x0: 0, y0: 0, x1: 800, y1: 450 }]
    const tag = one(everywhere)
    expect(tag).not.toBeNull()
    const t = tag as { x: number; y: number; w: number; h: number }
    expect(Math.max(box.x0 - (t.x + t.w), t.x - box.x1, box.y0 - (t.y + t.h), t.y - box.y1)).toBeLessThanOrEqual(0)
  })

  it('gives no tag to a finding with no box', () => {
    expect(layoutTags([null, { box, width: 80 }], [], [], 40, W, H)).toEqual([null, { x: 100, y: 60, w: 80, h: 40 }])
  })
})

describe('room for the numbered badges', () => {
  it('widens a picture narrower than a badge with blank space, and keeps the picture at its scale', () => {
    // A 20 by 2000 source becomes a 16 by 1600 picture; a badge is at least 34 pixels wide.
    const size = scaledSize(20, 2000, 800, 1600)
    expect(thumbnailCanvasSize(size, [34])).toEqual({ width: 34, height: 1600 })
    expect(thumbnailCanvasSize(size, [34, 48])).toEqual({ width: 48, height: 1600 })
    expect(size.scaleX).toBe(0.8)
  })

  it('heightens a picture shorter than a badge, and leaves a picture with no badges as it is', () => {
    const thin = scaledSize(2000, 1, 800, 1600)
    expect(thumbnailCanvasSize(thin, [34])).toEqual({ width: 800, height: BADGE_HEIGHT })
    expect(thumbnailCanvasSize(thin, [])).toEqual({ width: 800, height: 1 })
  })
})
