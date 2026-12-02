// Turns one pdf.js page into the facts the checks need: text lines with their size, position and
// the order a screen reader gets them in, and every image drawn with its text alternative status.
// Nothing here renders pixels, so it runs the same in the browser and in Node tests.

import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import type { StructTreeNode, TextContent, TextItem, TextStyle } from 'pdfjs-dist/types/src/display/api'
import type { Rect } from './contrast.ts'
import { NoPagesError } from './errors.ts'

/** pdf.js operator codes, passed in so this module does not load pdf.js itself. */
export type OpsTable = Readonly<Record<string, number>>

export interface TextLine {
  /** Position in the content stream, from 0. */
  readonly streamIndex: number
  readonly text: string
  /** Box in slide points, origin top left. */
  readonly box: Rect
  /** Font size in points: the size of most of the characters on the line. */
  readonly size: number
  readonly bold: boolean
  readonly fontName: string | null
  /** Marked as an Artifact, so a screen reader skips it. */
  readonly artifact: boolean
  /** Position in the order a screen reader reads, from 0, or null when it is not read at all. */
  readonly readPosition: number | null
}

export type ImageStatus = 'described' | 'decorative' | 'undescribed'

export interface SlideImage {
  readonly box: Rect
  readonly status: ImageStatus
  /** The /Alt or /ActualText of the tag around the image, when there is one. */
  readonly alt: string | null
  /** True when the image sits inside a tag whose /Alt is present but empty. */
  readonly emptyAlt: boolean
  /** True when the image is inside tagged content (marked content with an id). */
  readonly inTag: boolean
}

export interface SlideFacts {
  readonly pageNumber: number
  readonly width: number
  readonly height: number
  /** The page has a structure tree, so the reading order comes from tags. */
  readonly tagged: boolean
  readonly lines: readonly TextLine[]
  readonly images: readonly SlideImage[]
}

export interface DeckFacts {
  readonly pageCount: number
  readonly title: string | null
  readonly language: string | null
  /** /MarkInfo says the document is tagged. */
  readonly marked: boolean
}

type Matrix = readonly [number, number, number, number, number, number]
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

/** m applied first, then n (PDF's "concatenate m onto n"). */
export function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4],
    m[4] * n[1] + m[5] * n[3] + n[5],
  ]
}

function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

function boundsOf(points: readonly (readonly [number, number])[]): Rect {
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
}

function asMatrix(value: unknown): Matrix | null {
  if (value === null || typeof value !== 'object' || !('length' in value)) return null
  const arr = Array.from(value as ArrayLike<unknown>)
  if (arr.length !== 6 || !arr.every((v) => typeof v === 'number')) return null
  return arr as unknown as Matrix
}

function tagName(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (value !== null && typeof value === 'object' && 'name' in value && typeof value.name === 'string') return value.name
  return null
}

function mcidFromId(id: string | null | undefined): number | null {
  if (id === null || id === undefined) return null
  const match = /_mc(\d+)$/.exec(id)
  return match?.[1] === undefined ? null : Number(match[1])
}

const BOLD_NAME = /bold|black|heavy|semibold|demi/i

/** True when the font's PostScript name says it is a bold face. */
export function isBoldFontName(name: string | null): boolean {
  return name !== null && BOLD_NAME.test(name.replace(/^[A-Z]{6}\+/, ''))
}

interface StructInfo {
  /** Position of each marked content id in the depth-first order of the tag tree. */
  readonly order: Map<number, number>
  /** The nearest /Alt (or /ActualText) above each marked content id, if any. */
  readonly alt: Map<number, string>
}

export function readStructTree(tree: StructTreeNode | null): StructInfo | null {
  if (tree === null || tree.children.length === 0) return null
  const order = new Map<number, number>()
  const alt = new Map<number, string>()
  const walk = (node: StructTreeNode, inheritedAlt: string | undefined): void => {
    const nodeAlt = (node as StructTreeNode & { alt?: string }).alt ?? inheritedAlt
    for (const child of node.children) {
      if ('role' in child) walk(child, nodeAlt)
      else if (child.type === 'content') {
        const mcid = mcidFromId(child.id)
        if (mcid === null || order.has(mcid)) continue
        order.set(mcid, order.size)
        if (nodeAlt !== undefined) alt.set(mcid, nodeAlt)
      }
    }
  }
  walk(tree, undefined)
  return { order, alt }
}

interface RawItem {
  readonly str: string
  readonly box: Rect
  readonly size: number
  readonly baseline: number
  readonly fontName: string
  readonly artifact: boolean
  readonly mcid: number | null
}

type ToView = (x: number, y: number) => [number, number]

function itemBox(item: TextItem, style: TextStyle | undefined, toView: ToView): { box: Rect; size: number; baseline: number } {
  const [a, b, c, d, e, f] = item.transform as [number, number, number, number, number, number]
  const size = Math.hypot(c, d)
  const along = Math.hypot(a, b) || 1
  const dir: [number, number] = [a / along, b / along]
  const upLength = size || 1
  const up: [number, number] = [c / upLength, d / upLength]
  const ascent = style?.ascent !== undefined && style.ascent > 0 ? style.ascent : 0.8
  const descent = style?.descent !== undefined && style.descent < 0 ? style.descent : -0.2
  const corner = (t: number, h: number): [number, number] => toView(e + dir[0] * t + up[0] * h * size, f + dir[1] * t + up[1] * h * size)
  // Vertical text advances downwards from the pen by item.height, and each glyph is centred across
  // the column (the PDF default position vector), so the run is a column of the font's width.
  const box = style?.vertical === true
    ? boundsOf([corner(-size / 2, 0), corner(size / 2, 0), corner(-size / 2, -item.height / size), corner(size / 2, -item.height / size)])
    : boundsOf([corner(0, descent), corner(item.width, descent), corner(0, ascent), corner(item.width, ascent)])
  // The size is measured on the page as shown, so a /UserUnit other than 1 is counted like the box and the page size are.
  const [ox, oy] = toView(e, f)
  const [tx, ty] = toView(e + c, f + d)
  return { box, size: Math.hypot(tx - ox, ty - oy), baseline: oy }
}

/** Groups consecutive text items that sit on one baseline next to each other into lines. */
export function groupLines(items: readonly RawItem[]): RawItem[][] {
  const lines: RawItem[][] = []
  let current: RawItem[] = []
  for (const item of items) {
    const prev = current[current.length - 1]
    const sameLine =
      prev !== undefined &&
      prev.artifact === item.artifact &&
      prev.mcid === item.mcid &&
      Math.abs(prev.baseline - item.baseline) < 0.35 * Math.max(prev.size, item.size) &&
      item.box.x0 >= prev.box.x1 - 0.5 * prev.size &&
      item.box.x0 <= prev.box.x1 + 3 * prev.size
    if (!sameLine && current.length > 0) {
      lines.push(current)
      current = []
    }
    current.push(item)
  }
  if (current.length > 0) lines.push(current)
  return lines
}

function joinText(items: readonly RawItem[]): string {
  let text = ''
  let prev: RawItem | undefined
  for (const item of items) {
    const gap = prev === undefined ? 0 : item.box.x0 - prev.box.x1
    const needsSpace = prev !== undefined && gap > 0.15 * item.size && !/\s$/.test(text) && !/^\s/.test(item.str)
    text += (needsSpace ? ' ' : '') + item.str
    prev = item
  }
  return text.replace(/\s+/g, ' ').trim()
}

function dominant<T>(items: readonly RawItem[], key: (item: RawItem) => T): T {
  const weights = new Map<T, number>()
  for (const item of items) weights.set(key(item), (weights.get(key(item)) ?? 0) + Math.max(1, item.str.trim().length))
  let best: T = key(items[0] as RawItem)
  let bestWeight = -1
  for (const [value, weight] of weights) {
    if (weight > bestWeight) {
      best = value
      bestWeight = weight
    }
  }
  return best
}

function isTextItem(item: TextContent['items'][number]): item is TextItem {
  return 'str' in item
}

export interface PageDeps {
  readonly ops: OpsTable
  /** The PostScript name of a loaded font, or null. */
  readonly fontNameOf: (loadedName: string) => string | null
}

/** Smallest image side, in points, that is treated as a picture rather than a rule or spacer. */
export const MIN_IMAGE_SIDE = 8

export async function extractPage(page: PDFPageProxy, deps: PageDeps): Promise<SlideFacts> {
  const viewport = page.getViewport({ scale: 1 })
  const toView: ToView = (x, y) => {
    const [vx, vy] = viewport.convertToViewportPoint(x, y) as [number, number]
    return [vx, vy]
  }
  const opList = await page.getOperatorList()
  const content = await page.getTextContent({ includeMarkedContent: true })
  const struct = readStructTree(await page.getStructTree())

  // Text items, with the marked content they sit in.
  const stack: { tag: string | null; mcid: number | null }[] = []
  const raw: RawItem[] = []
  for (const item of content.items) {
    if (isTextItem(item)) {
      if (item.str.trim() === '') continue
      const { box, size, baseline } = itemBox(item, content.styles[item.fontName], toView)
      const artifact = stack.some((m) => m.tag === 'Artifact')
      const mcid = [...stack].reverse().find((m) => m.mcid !== null)?.mcid ?? null
      raw.push({ str: item.str, box, size, baseline, fontName: item.fontName, artifact, mcid })
    } else if (item.type === 'beginMarkedContent' || item.type === 'beginMarkedContentProps') {
      // pdf.js adds the tag name to marked content items, though its type does not declare it.
      const tag = (item as { tag?: unknown }).tag
      stack.push({ tag: typeof tag === 'string' ? tag : null, mcid: mcidFromId(item.id) })
    } else {
      stack.pop()
    }
  }

  const grouped = groupLines(raw)
  const readable = grouped
    .map((items, streamIndex) => ({ items, streamIndex }))
    .filter(({ items }) => {
      const first = items[0] as RawItem
      if (first.artifact) return false
      return struct === null || (first.mcid !== null && struct.order.has(first.mcid))
    })
    .sort((p, q) => {
      if (struct === null) return p.streamIndex - q.streamIndex
      const po = struct.order.get((p.items[0] as RawItem).mcid as number) ?? 0
      const qo = struct.order.get((q.items[0] as RawItem).mcid as number) ?? 0
      return po - qo || p.streamIndex - q.streamIndex
    })
  const readPositions = new Map(readable.map(({ streamIndex }, position) => [streamIndex, position]))

  const lines: TextLine[] = grouped.map((items, streamIndex) => {
    const fontKey = dominant(items, (i) => i.fontName)
    const fontName = deps.fontNameOf(fontKey)
    return {
      streamIndex,
      text: joinText(items),
      box: boundsOf(items.flatMap((i) => [[i.box.x0, i.box.y0] as const, [i.box.x1, i.box.y1] as const])),
      size: dominant(items, (i) => Math.round(i.size * 10) / 10),
      bold: isBoldFontName(fontName),
      fontName,
      artifact: (items[0] as RawItem).artifact,
      readPosition: readPositions.get(streamIndex) ?? null,
    }
  })

  // Images, from the operator list, with the transform and marked content they are drawn in.
  const { ops } = deps
  const imageOps = new Set(
    ['paintImageXObject', 'paintInlineImageXObject', 'paintImageMaskXObject', 'paintImageXObjectRepeat', 'paintInlineImageXObjectGroup', 'paintImageMaskXObjectGroup', 'paintImageMaskXObjectRepeat']
      .map((name) => ops[name])
      .filter((code): code is number => code !== undefined),
  )
  const images: SlideImage[] = []
  let ctm: Matrix = IDENTITY
  const ctmStack: Matrix[] = []
  const marks: { tag: string | null; mcid: number | null }[] = []
  opList.fnArray.forEach((fn, i) => {
    const args = opList.argsArray[i] as unknown[] | null
    if (fn === ops.save) ctmStack.push(ctm)
    else if (fn === ops.restore) ctm = ctmStack.pop() ?? IDENTITY
    else if (fn === ops.transform) {
      const m = asMatrix(args)
      if (m !== null) ctm = multiply(m, ctm)
    } else if (fn === ops.paintFormXObjectBegin) {
      ctmStack.push(ctm)
      const m = asMatrix(args?.[0])
      if (m !== null) ctm = multiply(m, ctm)
    } else if (fn === ops.paintFormXObjectEnd) ctm = ctmStack.pop() ?? IDENTITY
    else if (fn === ops.beginAnnotation) {
      // An annotation's appearance is drawn from the page's base transform, not from wherever the
      // page content left it: first its form matrix, then the transform that maps its box onto its
      // rectangle on the page (pdf.js passes [id, rect, transform, matrix, ...]).
      ctmStack.push(ctm)
      const placement = asMatrix(args?.[2])
      const matrix = asMatrix(args?.[3])
      ctm = multiply(matrix ?? IDENTITY, placement ?? IDENTITY)
    } else if (fn === ops.endAnnotation) ctm = ctmStack.pop() ?? IDENTITY
    else if (fn === ops.beginMarkedContent) marks.push({ tag: tagName(args?.[0]), mcid: null })
    else if (fn === ops.beginMarkedContentProps) {
      const mcid = args?.[1]
      marks.push({ tag: tagName(args?.[0]), mcid: typeof mcid === 'number' ? mcid : null })
    } else if (fn === ops.endMarkedContent) marks.pop()
    else if (imageOps.has(fn)) {
      const box = boundsOf([apply(ctm, 0, 0), apply(ctm, 1, 0), apply(ctm, 0, 1), apply(ctm, 1, 1)].map(([x, y]) => toView(x, y)))
      if (box.x1 - box.x0 < MIN_IMAGE_SIDE || box.y1 - box.y0 < MIN_IMAGE_SIDE) return
      if (marks.some((m) => m.tag === 'Artifact')) {
        images.push({ box, status: 'decorative', alt: null, emptyAlt: false, inTag: false })
        return
      }
      const mcid = [...marks].reverse().find((m) => m.mcid !== null)?.mcid ?? null
      const alt = struct !== null && mcid !== null ? struct.alt.get(mcid) : undefined
      const trimmed = alt?.trim() ?? ''
      images.push({
        box,
        status: trimmed === '' ? 'undescribed' : 'described',
        alt: trimmed === '' ? null : trimmed,
        emptyAlt: alt !== undefined && trimmed === '',
        inTag: mcid !== null,
      })
    }
  })

  return { pageNumber: page.pageNumber, width: viewport.width, height: viewport.height, tagged: struct !== null, lines, images }
}

export async function extractDeck(doc: PDFDocumentProxy): Promise<DeckFacts> {
  if (doc.numPages === 0) throw new NoPagesError()
  const { info, metadata } = await doc.getMetadata()
  const record = info as Record<string, unknown>
  // Some exporters write the title only in the XMP metadata (dc:title), which readers also show.
  const xmpTitle = (metadata as { get?: (name: string) => unknown } | null)?.get?.('dc:title')
  const title = [record.Title, xmpTitle].map((t) => (typeof t === 'string' ? t.trim() : '')).find((t) => t !== '') ?? null
  const language = typeof record.Language === 'string' && record.Language.trim() !== '' ? record.Language.trim() : null
  const markInfo = (await doc.getMarkInfo()) as unknown
  const marked = markInfo instanceof Map ? markInfo.get('Marked') === true : (markInfo as { Marked?: boolean } | null)?.Marked === true
  return { pageCount: doc.numPages, title, language, marked }
}
