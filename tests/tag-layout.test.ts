// The tags drawn on a slide picture must never hide the slide's own text: each sits beside its
// finding's box, on no text line and on no other tag, inside the picture.

import { beforeAll, describe, expect, it } from 'vitest'
import { checkSlide, DEFAULT_SETTINGS } from '../src/checks.ts'
import { contrastRatio, type ColourSample, type Rect, type Rgb } from '../src/contrast.ts'
import type { SlideFacts } from '../src/extract.ts'
import { BADGE_HEIGHT, layoutTags, THUMB_WIDTH, type Placed, type TagRequest } from '../src/render.ts'
import { analyseFile, samplePath } from './helpers/node-pdf.ts'

/** The two lines of the problem sample the browser test finds low in contrast from real pixels; every other line reads as black on white. */
const PALE: Record<string, [Rgb, Rgb]> = {
  'The Water Cycle': [[0xb4, 0xb4, 0xb4], [255, 255, 255]],
  'Oceans hold almost all of it': [[255, 255, 255], [0xf5, 0xd0, 0x00]],
}

function samples(facts: SlideFacts, pale: boolean): Map<number, ColourSample> {
  return new Map(facts.lines.map((line) => {
    const [text, background] = (pale ? PALE[line.text] : undefined) ?? [[0, 0, 0], [255, 255, 255]]
    return [line.streamIndex, { kind: 'measured', text, background, ratio: contrastRatio(text, background), backgroundShare: 0.8, busyBackground: false }]
  }))
}

const overlaps = (a: Rect, b: Rect): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1
const rect = (p: Placed): Rect => ({ x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h })

interface Laid {
  slide: number
  boxes: Rect[]
  tags: Placed[]
  text: { rect: Rect; text: string; own: boolean[] }[]
  width: number
  height: number
}

/** Lays out the tags of one slide as the thumbnail does, with tag widths a generous estimate of the drawn text. */
function lay(facts: SlideFacts, pale: boolean): Laid {
  const k = THUMB_WIDTH / facts.width
  const width = THUMB_WIDTH
  const height = Math.round(facts.height * k)
  const scale = (r: Rect): Rect => ({ x0: r.x0 * k, y0: r.y0 * k, x1: r.x1 * k, y1: r.y1 * k })
  const findings = checkSlide(facts, samples(facts, pale), DEFAULT_SETTINGS).findings.filter((f) => f.box !== null)
  const requests: TagRequest[] = findings.map((f, i) => {
    const b = scale(f.box as Rect)
    return { box: { x0: b.x0 - 5, y0: b.y0 - 5, x1: b.x1 + 5, y1: b.y1 + 5 }, width: 48 + 16 * (String(i + 1).length + f.mark.length) }
  })
  const text = facts.lines.map((l) => ({ rect: scale(l.box), text: l.text, own: findings.map((f) => f.box === l.box) }))
  const tags = layoutTags(requests, text.map((t) => t.rect), facts.images.map((i) => scale(i.box)), BADGE_HEIGHT, width, height).filter((t): t is Placed => t !== null)
  return { slide: facts.pageNumber, boxes: requests.map((r) => r.box), tags, text, width, height }
}

function problems(laid: Laid): string[] {
  const out: string[] = []
  laid.tags.forEach((tag, i) => {
    const r = rect(tag)
    for (const t of laid.text) if (!t.own[i] && overlaps(r, t.rect)) out.push(`slide ${String(laid.slide)} tag ${String(i + 1)} covers "${t.text}"`)
    laid.tags.forEach((other, j) => {
      if (j > i && overlaps(r, rect(other))) out.push(`slide ${String(laid.slide)} tags ${String(i + 1)} and ${String(j + 1)} overlap`)
    })
    if (tag.x < 0 || tag.y < 0 || tag.x + tag.w > laid.width || tag.y + tag.h > laid.height) out.push(`slide ${String(laid.slide)} tag ${String(i + 1)} leaves the picture`)
    const box = laid.boxes[i] as Rect
    // Touching the outlined box: no gap between the tag and the box on either axis.
    const gapX = Math.max(box.x0 - r.x1, r.x0 - box.x1, 0)
    const gapY = Math.max(box.y0 - r.y1, r.y0 - box.y1, 0)
    if (gapX > 0.5 || gapY > 0.5) out.push(`slide ${String(laid.slide)} tag ${String(i + 1)} is ${String(Math.round(Math.max(gapX, gapY)))} px from its box`)
  })
  return out
}

describe('tags on the slide picture', () => {
  const decks: Record<string, SlideFacts[]> = {}
  beforeAll(async () => {
    for (const name of ['water-cycle-with-problems.pdf', 'water-cycle-accessible.pdf']) decks[name] = (await analyseFile(samplePath(name))).slides
  })

  it('do not cover the title of slide 3 of the problem sample', () => {
    const slide3 = lay(decks['water-cycle-with-problems.pdf']?.[2] as SlideFacts, true)
    expect(slide3.tags).toHaveLength(2)
    expect(problems(slide3)).toEqual([])
  })

  it('cover no text, no other tag, stay in the picture and touch their box, on every slide of both samples', () => {
    const all = Object.entries(decks).flatMap(([name, slides]) => slides.map((facts) => lay(facts, name === 'water-cycle-with-problems.pdf')))
    expect(all.reduce((n, l) => n + l.tags.length, 0)).toBe(8)
    expect(all.flatMap(problems)).toEqual([])
  })
})
