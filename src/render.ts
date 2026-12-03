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
  /** Pixels per slide point across. */
  readonly scaleX: number
  /** Pixels per slide point down; differs from scaleX only when a side was rounded to a few pixels. */
  readonly scaleY: number
}

export async function renderSlide(page: PDFPageProxy): Promise<Rendered> {
  const base = page.getViewport({ scale: 1 })
  const scale = Math.min(4, RENDER_SIDE / Math.max(base.width, base.height))
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  await page.render({ canvas, viewport, background: 'rgb(255,255,255)' }).promise
  return { canvas, scaleX: scale, scaleY: scale }
}

function scaled(box: Rect, scaleX: number, scaleY: number): Rect {
  return { x0: box.x0 * scaleX, y0: box.y0 * scaleY, x1: box.x1 * scaleX, y1: box.y1 * scaleY }
}

export function measureContrast(facts: SlideFacts, rendered: Rendered): Map<number, ColourSample> {
  const { canvas, scaleX, scaleY } = rendered
  const context = canvas.getContext('2d', { willReadFrequently: true })
  const samples = new Map<number, ColourSample>()
  if (context === null) return samples
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
  for (const line of facts.lines) samples.set(line.streamIndex, estimateTextColours(data, canvas.width, canvas.height, scaled(line.box, scaleX, scaleY)))
  return samples
}

/** Tallest thumbnail in pixels, so a very tall page does not ask for a canvas too large to draw. */
export const THUMB_MAX_HEIGHT = 2 * THUMB_WIDTH

/**
 * A size that fits within maxWidth by maxHeight with the same shape, and never has a side of 0 pixels,
 * with the scale each axis is drawn at when the picture is stretched to it. Each side is rounded on
 * its own, so on a very thin picture the two scales differ, and overlays must use both.
 */
export function scaledSize(width: number, height: number, maxWidth: number, maxHeight: number): { width: number; height: number; scaleX: number; scaleY: number } {
  const ratio = Math.min(maxWidth / width, maxHeight / height)
  const w = Math.max(1, Math.round(width * ratio))
  const h = Math.max(1, Math.round(height * ratio))
  return { width: w, height: h, scaleX: w / width, scaleY: h / height }
}

/** A copy at thumbnail width, so the full-size pixels can be released after measuring. */
export function shrink(rendered: Rendered): Rendered {
  const { width, height } = rendered.canvas
  const size = scaledSize(width, height, Math.min(width, THUMB_WIDTH), Math.min(height, THUMB_MAX_HEIGHT))
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  canvas.getContext('2d')?.drawImage(rendered.canvas, 0, 0, canvas.width, canvas.height)
  // Releases the full-size bitmap.
  rendered.canvas.width = 0
  rendered.canvas.height = 0
  return { canvas, scaleX: rendered.scaleX * size.scaleX, scaleY: rendered.scaleY * size.scaleY }
}

export interface Placed {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

/**
 * Where a numbered badge goes so that it covers no badge already placed: at the wanted spot if it
 * is free, else the nearest free spot along the same row (right first, then left, ending at the
 * picture's edges), else the same search on the rows below, then on the rows above. Every badge stays
 * inside the picture, so every number can be read.
 */
export function placeBadge(placed: readonly Placed[], x: number, y: number, w: number, h: number, width: number, height: number): { x: number; y: number } {
  const gap = 4
  const free = (bx: number, by: number): boolean => !placed.some((p) => bx < p.x + p.w && p.x < bx + w && by < p.y + p.h && p.y < by + h)
  const maxX = Math.max(0, width - w)
  const maxY = Math.max(0, height - h)
  const startX = Math.max(0, Math.min(maxX, x))
  const startY = Math.max(0, Math.min(maxY, y))
  const inRow = (by: number): number | null => {
    for (let step = 0; ; step += 1) {
      const right = Math.min(maxX, startX + step * (w + gap))
      if (free(right, by)) return right
      const left = Math.max(0, startX - step * (w + gap))
      if (free(left, by)) return left
      if (right === maxX && left === 0) return null
    }
  }
  const rows: number[] = []
  for (let by = startY; by <= maxY; by += h + gap) rows.push(by)
  if (!rows.includes(maxY)) rows.push(maxY)
  for (let by = startY - (h + gap); by >= 0; by -= h + gap) rows.push(by)
  if (!rows.includes(0)) rows.push(0)
  for (const by of rows) {
    const bx = inRow(by)
    if (bx !== null) return { x: bx, y: by }
  }
  return { x: startX, y: startY }
}

/** Height of a numbered badge in thumbnail pixels; its width grows with the number. */
export const BADGE_HEIGHT = 34
const BADGE_FONT = 'bold 26px system-ui, sans-serif'

/**
 * The canvas for a thumbnail: the picture's size, widened or heightened with blank space when the
 * picture is smaller than a badge, so every badge and its number fit whole. The picture itself keeps
 * its scale, so the boxes still land on their text.
 */
export function thumbnailCanvasSize(picture: { width: number; height: number }, badgeWidths: readonly number[]): { width: number; height: number } {
  if (badgeWidths.length === 0) return { width: picture.width, height: picture.height }
  return { width: Math.max(picture.width, ...badgeWidths), height: Math.max(picture.height, BADGE_HEIGHT) }
}

/** The thumbnail as a PNG data URL, with a numbered box for every finding that has a place. */
export function thumbnail(rendered: Rendered, findings: readonly Finding[]): string {
  const { canvas: source } = rendered
  const size = scaledSize(source.width, source.height, THUMB_WIDTH, THUMB_MAX_HEIGHT)
  const canvas = document.createElement('canvas')
  const measure = canvas.getContext('2d')
  if (measure === null) return ''
  const badgeWidth = (index: number): number => {
    measure.font = BADGE_FONT
    return Math.max(BADGE_HEIGHT, measure.measureText(String(index + 1)).width + 14)
  }
  const badgeWidths = findings.flatMap((f, index) => (f.box === null ? [] : [badgeWidth(index)]))
  const room = thumbnailCanvasSize(size, badgeWidths)
  // Setting the size clears the canvas and its drawing state.
  canvas.width = room.width
  canvas.height = room.height
  const ctx = canvas.getContext('2d')
  if (ctx === null) return ''
  if (room.width > size.width || room.height > size.height) {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  ctx.drawImage(source, 0, 0, size.width, size.height)
  const kx = rendered.scaleX * size.scaleX
  const ky = rendered.scaleY * size.scaleY
  const placed: { x: number; y: number; w: number; h: number }[] = []
  findings.forEach((finding, index) => {
    if (finding.box === null) return
    const x = finding.box.x0 * kx - 4
    const y = finding.box.y0 * ky - 4
    const w = (finding.box.x1 - finding.box.x0) * kx + 8
    const h = (finding.box.y1 - finding.box.y0) * ky + 8
    // A black and yellow double outline stays visible on light and dark slides.
    ctx.lineWidth = 6
    ctx.strokeStyle = '#000000'
    ctx.strokeRect(x, y, w, h)
    ctx.lineWidth = 3
    ctx.strokeStyle = '#ffd60a'
    ctx.strokeRect(x, y, w, h)
    const label = String(index + 1)
    const badge = badgeWidth(index)
    const { x: bx, y: by } = placeBadge(placed, x - 3, y - BADGE_HEIGHT < 0 ? Math.max(0, y + 3) : y - BADGE_HEIGHT, badge, BADGE_HEIGHT, canvas.width, canvas.height)
    placed.push({ x: bx, y: by, w: badge, h: BADGE_HEIGHT })
    ctx.fillStyle = '#000000'
    ctx.fillRect(bx, by, badge, BADGE_HEIGHT)
    ctx.fillStyle = '#ffd60a'
    ctx.fillRect(bx + 3, by + 3, badge - 6, BADGE_HEIGHT - 6)
    ctx.fillStyle = '#000000'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, bx + badge / 2, by + BADGE_HEIGHT / 2 + 1)
  })
  return canvas.toDataURL('image/png')
}
