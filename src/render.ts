// Renders a slide to pixels, measures the colours behind every text line, and draws the thumbnail
// with numbered boxes. Browser only.

import type { PDFPageProxy } from 'pdfjs-dist'
import type { Finding } from './checks.ts'
import { estimateTextColours, type ColourSample, type Rect } from './contrast.ts'
import type { SlideFacts } from './extract.ts'

/** Longest side of the rendered slide in pixels; large enough that the core of small glyphs is solid. */
export const RENDER_SIDE = 2000
export const THUMB_WIDTH = 800

export interface Rendered {
  readonly canvas: HTMLCanvasElement
  /** Pixels per slide point. */
  readonly scale: number
}

export async function renderSlide(page: PDFPageProxy): Promise<Rendered> {
  const base = page.getViewport({ scale: 1 })
  const scale = Math.min(4, RENDER_SIDE / Math.max(base.width, base.height))
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  await page.render({ canvas, viewport, background: 'rgb(255,255,255)' }).promise
  return { canvas, scale }
}

function scaled(box: Rect, scale: number): Rect {
  return { x0: box.x0 * scale, y0: box.y0 * scale, x1: box.x1 * scale, y1: box.y1 * scale }
}

export function measureContrast(facts: SlideFacts, rendered: Rendered): Map<number, ColourSample> {
  const { canvas, scale } = rendered
  const context = canvas.getContext('2d', { willReadFrequently: true })
  const samples = new Map<number, ColourSample>()
  if (context === null) return samples
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
  for (const line of facts.lines) samples.set(line.streamIndex, estimateTextColours(data, canvas.width, canvas.height, scaled(line.box, scale)))
  return samples
}

/** Tallest thumbnail in pixels, so a very tall page does not ask for a canvas too large to draw. */
export const THUMB_MAX_HEIGHT = 2 * THUMB_WIDTH

/** A size that fits within maxWidth by maxHeight with the same shape, and never has a side of 0 pixels. */
export function scaledSize(width: number, height: number, maxWidth: number, maxHeight: number): { width: number; height: number } {
  const ratio = Math.min(maxWidth / width, maxHeight / height)
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) }
}

/** A copy at thumbnail width, so the full-size pixels can be released after measuring. */
export function shrink(rendered: Rendered): Rendered {
  const { width, height } = rendered.canvas
  const size = scaledSize(width, height, Math.min(width, THUMB_WIDTH), Math.min(height, THUMB_MAX_HEIGHT))
  const ratio = Math.min(size.width / width, size.height / height)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  canvas.getContext('2d')?.drawImage(rendered.canvas, 0, 0, canvas.width, canvas.height)
  // Releases the full-size bitmap.
  rendered.canvas.width = 0
  rendered.canvas.height = 0
  return { canvas, scale: rendered.scale * ratio }
}

export interface Placed {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

/**
 * Where a numbered badge goes so that it covers no badge already placed: at the wanted spot if it
 * is free, else the nearest free spot along the same row (right first, then left), else the same
 * search on the rows below. Every badge stays inside the picture, so every number can be read.
 */
export function placeBadge(placed: readonly Placed[], x: number, y: number, w: number, h: number, width: number, height: number): { x: number; y: number } {
  const gap = 4
  const free = (bx: number, by: number): boolean => !placed.some((p) => bx < p.x + p.w && p.x < bx + w && by < p.y + p.h && p.y < by + h)
  const maxX = Math.max(0, width - w)
  const maxY = Math.max(0, height - h)
  const startX = Math.max(0, Math.min(maxX, x))
  for (let by = Math.max(0, Math.min(maxY, y)); by <= maxY; by += h + gap) {
    for (let step = 0; step * (w + gap) <= maxX; step += 1) {
      const right = startX + step * (w + gap)
      if (right <= maxX && free(right, by)) return { x: right, y: by }
      const left = startX - step * (w + gap)
      if (left >= 0 && free(left, by)) return { x: left, y: by }
    }
  }
  return { x: startX, y: Math.max(0, Math.min(maxY, y)) }
}

/** The thumbnail as a PNG data URL, with a numbered box for every finding that has a place. */
export function thumbnail(rendered: Rendered, findings: readonly Finding[]): string {
  const { canvas: source, scale } = rendered
  const size = scaledSize(source.width, source.height, THUMB_WIDTH, THUMB_MAX_HEIGHT)
  const ratio = Math.min(size.width / source.width, size.height / source.height)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (ctx === null) return ''
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  const k = scale * ratio
  const placed: { x: number; y: number; w: number; h: number }[] = []
  const BADGE_H = 34
  findings.forEach((finding, index) => {
    if (finding.box === null) return
    const x = finding.box.x0 * k - 4
    const y = finding.box.y0 * k - 4
    const w = (finding.box.x1 - finding.box.x0) * k + 8
    const h = (finding.box.y1 - finding.box.y0) * k + 8
    // A black and yellow double outline stays visible on light and dark slides.
    ctx.lineWidth = 6
    ctx.strokeStyle = '#000000'
    ctx.strokeRect(x, y, w, h)
    ctx.lineWidth = 3
    ctx.strokeStyle = '#ffd60a'
    ctx.strokeRect(x, y, w, h)
    const label = String(index + 1)
    ctx.font = 'bold 26px system-ui, sans-serif'
    const badge = Math.max(BADGE_H, ctx.measureText(label).width + 14)
    const { x: bx, y: by } = placeBadge(placed, x - 3, y - BADGE_H < 0 ? Math.max(0, y + 3) : y - BADGE_H, badge, BADGE_H, canvas.width, canvas.height)
    placed.push({ x: bx, y: by, w: badge, h: BADGE_H })
    ctx.fillStyle = '#000000'
    ctx.fillRect(bx, by, badge, BADGE_H)
    ctx.fillStyle = '#ffd60a'
    ctx.fillRect(bx + 3, by + 3, badge - 6, BADGE_H - 6)
    ctx.fillStyle = '#000000'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, bx + badge / 2, by + BADGE_H / 2 + 1)
  })
  return canvas.toDataURL('image/png')
}
