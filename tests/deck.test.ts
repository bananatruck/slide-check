import { describe, expect, it } from 'vitest'
import { deckBarriers } from '../src/deck.ts'
import type { SlideFacts } from '../src/extract.ts'

function page(extra: Partial<SlideFacts> = {}): SlideFacts {
  return { pageNumber: 1, width: 960, height: 540, tagged: false, lines: [], images: [], ...extra }
}
const withText = page({ lines: [{ streamIndex: 0, text: 'Hi', box: { x0: 0, y0: 0, x1: 10, y1: 10 }, size: 24, bold: false, fontName: null, artifact: false, readPosition: 0 }] })
const picture = { box: { x0: 0, y0: 0, x1: 960, y1: 540 }, status: 'undescribed' as const, alt: null, emptyAlt: false, inTag: false }

describe('deck-level barriers', () => {
  it('reports missing tags, language and title', () => {
    expect(deckBarriers({ pageCount: 3, title: null, language: null, marked: false }, [withText]).map((b) => b.name)).toEqual(['No tags', 'No document language', 'No title'])
  })

  it('accepts a structure tree without a MarkInfo flag as tagged', () => {
    expect(deckBarriers({ pageCount: 3, title: 'T', language: 'en', marked: false }, [{ ...withText, tagged: true }])).toEqual([])
  })

  it('reports nothing for a complete file', () => {
    expect(deckBarriers({ pageCount: 3, title: 'T', language: 'fr-CA', marked: true }, [withText])).toEqual([])
  })

  it('says when no slide has a text layer, as in a scanned deck or one with text turned into outlines', () => {
    const complete = { pageCount: 2, title: 'T', language: 'en', marked: true }
    const scanned = deckBarriers(complete, [page({ images: [picture] }), page({ pageNumber: 2, images: [picture] })])
    expect(scanned.map((b) => b.name)).toEqual(['No text layer'])
    expect(scanned[0]?.detail).toMatch(/^None of the 2 slides has a text layer/)
    expect(deckBarriers(complete, [page(), page({ pageNumber: 2 })]).map((b) => b.name)).toEqual(['No text layer'])
    expect(deckBarriers(complete, [page({ images: [picture] }), withText])).toEqual([])
  })
})
