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

  it('tells text marked as decoration apart from a missing text layer', () => {
    // A scanned deck whose only text is an Artifact-marked page number has a text layer; what it lacks
    // is text a screen reader reads.
    const complete = { pageCount: 2, title: 'T', language: 'en', marked: true }
    const pageNumber = { ...(withText.lines[0] as SlideFacts['lines'][number]), text: '1', artifact: true }
    const barriers = deckBarriers(complete, [page({ images: [picture], lines: [pageNumber] }), page({ pageNumber: 2, images: [picture] })])
    expect(barriers.map((b) => b.name)).toEqual(['No readable text'])
    expect(barriers[0]?.detail).toMatch(/^All the text in this deck \(1 line\) is marked as decoration/)
    expect(barriers[0]?.detail).not.toMatch(/text layer|nothing to measure/)
  })
})
