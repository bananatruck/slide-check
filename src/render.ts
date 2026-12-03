// Renders a slide to pixels, measures the colours behind every text line, and draws the thumbnail
// with a box around each finding and a tag beside it with its number and measured value. Browser only.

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

const area = (a: Rect, b: Rect): number => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))

/** A tag wanted beside a finding's outlined box, in thumbnail pixels. */
export interface TagRequest {
  readonly box: Rect
  readonly width: number
}

/**
 * Where each finding's tag goes, in thumbnail pixels; null where the finding has no box.
 * A tag always touches its box: above it at the left, below it at the left, above or below at the
 * right, beside it, then any other spot along its edges. The first spot that covers no line of the
 * slide's text, no other tag and no picture wins. When every spot covers something, the one that
 * covers least wins, counting another tag worst, then text, then a picture or the finding's own box.
 * Every tag stays inside the picture, so every number and value can be read.
 */
export function layoutTags(requests: readonly (TagRequest | null)[], text: readonly Rect[], pictures: readonly Rect[], tagHeight: number, width: number, height: number): (Placed | null)[] {
  const placed: Rect[] = []
  const h = tagHeight
  return requests.map((request) => {
    if (request === null) return null
    const { box, width: w } = request
    const spots: [number, number][] = [
      [box.x0, box.y0 - h],
      [box.x0, box.y1],
      [box.x1 - w, box.y0 - h],
      [box.x1 - w, box.y1],
      [box.x1, box.y0],
      [box.x0 - w, box.y0],
    ]
    for (let x = box.x0 - w; x <= box.x1; x += 8) spots.push([x, box.y0 - h], [x, box.y1])
    for (let y = box.y0 - h; y <= box.y1; y += 8) spots.push([box.x1, y], [box.x0 - w, y])
    const inside = spots.map(([x, y]): Rect => {
      const cx = Math.max(0, Math.min(Math.max(0, width - w), x))
      const cy = Math.max(0, Math.min(Math.max(0, height - h), y))
      return { x0: cx, y0: cy, x1: cx + w, y1: cy + h }
    })
    // Kept inside the picture, a spot can drift off its box; such spots are used only if no other is left.
    const touching = inside.filter((r) => Math.max(box.x0 - r.x1, r.x0 - box.x1, box.y0 - r.y1, r.y0 - box.y1) <= 0)
    const cost = (r: Rect): number =>
      1e6 * placed.reduce((sum, p) => sum + area(r, p), 0) +
      1e3 * text.reduce((sum, t) => sum + area(r, t), 0) +
      pictures.reduce((sum, p) => sum + area(r, p), 0) +
      area(r, box)
    const pool = touching.length > 0 ? touching : inside
    let best: Rect = pool[0] ?? { x0: 0, y0: 0, x1: w, y1: h }
    let bestCost = Infinity
    for (const r of pool) {
      const c = cost(r)
      if (c < bestCost) {
        best = r
        bestCost = c
        if (c === 0) break
      }
    }
    placed.push(best)
    return { x: best.x0, y: best.y0, w, h }
  })
}

/** Height of a finding's tag in thumbnail pixels; its width grows with the number and the value. */
export const BADGE_HEIGHT = 40
export const BADGE_FONT = '600 24px "JetBrains Mono", ui-monospace, monospace'
/** The deep rose of the page's accent, for marks on a slide (white on it is 9.11:1), and the paper the slide sits on. */
const MARK = '#8a1159'
const PAPER = '#ffffff'
const PAD = 8

/**
 * The canvas for a thumbnail: the picture's size, widened or heightened with blank space when the
 * picture is smaller than a tag, so every tag and its text fit whole. The picture itself keeps
 * its scale, so the boxes still land on their text.
 */
export function thumbnailCanvasSize(picture: { width: number; height: number }, badgeWidths: readonly number[]): { width: number; height: number } {
  if (badgeWidths.length === 0) return { width: picture.width, height: picture.height }
  return { width: Math.max(picture.width, ...badgeWidths), height: Math.max(picture.height, BADGE_HEIGHT) }
}

/**
 * The thumbnail as a PNG data URL. Every finding that has a place gets a box around it and a tag
 * touching it with its number and its measured value, so the barrier and how far off it is are read
 * together on the slide; the tags are laid out so they hide none of the slide's text (layoutTags).
 * Box and tag are outlined in white, so they stay visible on dark slides too.
 */
export function thumbnail(rendered: Rendered, findings: readonly Finding[], slide: Pick<SlideFacts, 'lines' | 'images'>): string {
  const { canvas: source } = rendered
  const size = scaledSize(source.width, source.height, THUMB_WIDTH, THUMB_MAX_HEIGHT)
  const canvas = document.createElement('canvas')
  const measure = canvas.getContext('2d')
  if (measure === null) return ''
  const parts = (finding: Finding, index: number): { label: string; numberWidth: number; width: number } => {
    measure.font = BADGE_FONT
    const label = String(index + 1)
    const numberWidth = Math.max(BADGE_HEIGHT - 8, measure.measureText(label).width + 12)
    const width = 4 + numberWidth + PAD + measure.measureText(finding.mark).width + PAD + 4
    return { label, numberWidth, width: Math.ceil(width) }
  }
  const badgeWidths = findings.flatMap((f, index) => (f.box === null ? [] : [parts(f, index).width]))
  const room = thumbnailCanvasSize(size, badgeWidths)
  // Setting the size clears the canvas and its drawing state.
  canvas.width = room.width
  canvas.height = room.height
  const ctx = canvas.getContext('2d')
  if (ctx === null) return ''
  if (room.width > size.width || room.height > size.height) {
    ctx.fillStyle = PAPER
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  ctx.drawImage(source, 0, 0, size.width, size.height)
  const kx = rendered.scaleX * size.scaleX
  const ky = rendered.scaleY * size.scaleY
  const scale = (r: Rect): Rect => ({ x0: r.x0 * kx, y0: r.y0 * ky, x1: r.x1 * kx, y1: r.y1 * ky })
  const outlined = findings.map((f) => {
    if (f.box === null) return null
    const b = scale(f.box)
    return { x0: b.x0 - 5, y0: b.y0 - 5, x1: b.x1 + 5, y1: b.y1 + 5 }
  })
  // Every box first, so no later box is drawn across an earlier tag.
  for (const box of outlined) {
    if (box === null) continue
    ctx.lineWidth = 8
    ctx.strokeStyle = PAPER
    ctx.strokeRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0)
    ctx.lineWidth = 4
    ctx.strokeStyle = MARK
    ctx.strokeRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0)
  }
  const tags = layoutTags(
    outlined.map((box, index) => (box === null ? null : { box, width: parts(findings[index] as Finding, index).width })),
    slide.lines.map((l) => scale(l.box)),
    slide.images.map((i) => scale(i.box)),
    BADGE_HEIGHT,
    canvas.width,
    canvas.height,
  )
  findings.forEach((finding, index) => {
    const tag = tags[index]
    if (tag === null || tag === undefined) return
    const { label, numberWidth } = parts(finding, index)
    const { x: bx, y: by, w: badge } = tag
    // White rim, accent body, the number in a white square, the value in white beside it.
    ctx.fillStyle = PAPER
    ctx.fillRect(bx, by, badge, BADGE_HEIGHT)
    ctx.fillStyle = MARK
    ctx.fillRect(bx + 2, by + 2, badge - 4, BADGE_HEIGHT - 4)
    ctx.fillStyle = PAPER
    ctx.fillRect(bx + 4, by + 4, numberWidth, BADGE_HEIGHT - 8)
    ctx.font = BADGE_FONT
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    ctx.fillStyle = MARK
    ctx.fillText(label, bx + 4 + numberWidth / 2, by + BADGE_HEIGHT / 2 + 1)
    ctx.textAlign = 'left'
    ctx.fillStyle = PAPER
    ctx.fillText(finding.mark, bx + 4 + numberWidth + PAD, by + BADGE_HEIGHT / 2 + 1)
  })
  return canvas.toDataURL('image/png')
}
