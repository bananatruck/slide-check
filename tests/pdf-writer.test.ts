import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { accessibleDeck, problemDeck } from '../scripts/lib/decks.ts'
import { pdfString, writeDeck } from '../scripts/lib/pdf-writer.ts'
import { pictureOfWords } from '../scripts/lib/raster.ts'

const samples = join(import.meta.dirname, '..', 'public', 'samples')

describe('sample PDF writer', () => {
  it('escapes literal strings and refuses non-ASCII text', () => {
    expect(pdfString('a (b) \\ c')).toBe('(a \\(b\\) \\\\ c)')
    expect(() => pdfString('café')).toThrow(/printable ASCII/)
  })

  it('writes the same bytes every time', () => {
    expect(writeDeck(problemDeck)).toEqual(writeDeck(problemDeck))
  })

  it('writes a cross-reference table whose offsets point at each object', () => {
    const bytes = writeDeck(accessibleDeck)
    const text = new TextDecoder('latin1').decode(bytes)
    const startxref = Number(/startxref\n(\d+)/.exec(text)?.[1])
    const table = text.slice(startxref).split('\n').slice(3)
    const offsets = table.filter((line) => / 00000 n $/.test(line)).map((line) => Number(line.slice(0, 10)))
    expect(offsets.length).toBeGreaterThan(10)
    offsets.forEach((offset, index) => {
      expect(text.slice(offset, offset + 12)).toMatch(new RegExp(`^${String(index + 1)} 0 obj`))
    })
  })

  it('draws pixel words with no unknown characters', () => {
    expect(() => pictureOfWords(['QUIZ!'], [0, 0, 0], [255, 255, 255], 1)).toThrow(/No pixel glyph/)
    expect(pictureOfWords(['QUIZ'], [0, 0, 0], [255, 255, 255], 2).width).toBe((4 * 6 + 2) * 2)
  })

  it('matches the committed sample files, so they are never stale', () => {
    expect(new Uint8Array(readFileSync(join(samples, 'water-cycle-accessible.pdf')))).toEqual(writeDeck(accessibleDeck))
    expect(new Uint8Array(readFileSync(join(samples, 'water-cycle-with-problems.pdf')))).toEqual(writeDeck(problemDeck))
  })
})
