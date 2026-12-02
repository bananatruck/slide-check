import { describe, expect, it } from 'vitest'
import { scaledSize } from '../src/render.ts'

describe('canvas sizes for the slide picture', () => {
  it('scales to the target width and keeps the shape', () => {
    expect(scaledSize(2000, 1125, 800, 1600)).toEqual({ width: 800, height: 450 })
  })

  it('never gives a side of zero pixels, which a canvas cannot be drawn from', () => {
    // A 3000 by 1 point page renders at 2000 by 1 pixels; at 800 wide its height would round to 0.
    expect(scaledSize(2000, 1, 800, 1600)).toEqual({ width: 800, height: 1 })
  })

  it('keeps a very tall page within the height limit instead of making a canvas too large to draw', () => {
    expect(scaledSize(1, 2000, 800, 1600)).toEqual({ width: 1, height: 1600 })
  })
})
