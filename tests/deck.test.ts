import { describe, expect, it } from 'vitest'
import { deckBarriers } from '../src/deck.ts'

describe('deck-level barriers', () => {
  it('reports missing tags, language and title', () => {
    expect(deckBarriers({ pageCount: 3, title: null, language: null, marked: false }, false).map((b) => b.name)).toEqual(['No tags', 'No document language', 'No title'])
  })

  it('accepts a structure tree without a MarkInfo flag as tagged', () => {
    expect(deckBarriers({ pageCount: 3, title: 'T', language: 'en', marked: false }, true)).toEqual([])
  })

  it('reports nothing for a complete file', () => {
    expect(deckBarriers({ pageCount: 3, title: 'T', language: 'fr-CA', marked: true }, false)).toEqual([])
  })
})
