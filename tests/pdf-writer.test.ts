import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { accessibleDeck, problemDeck } from '../scripts/lib/decks.ts'
import { pdfString, writeDeck } from '../scripts/lib/pdf-writer.ts'
import { pictureOfWords } from '../scripts/lib/raster.ts'

const samples = join(import.meta.dirname, '..', 'public', 'samples')

/**
 * What a PDF from the writer says, with each compressed stream decompressed: its header, every
 * object's dictionary and stream content, and its trailer. zlib builds differ in the bytes they
 * compress the same pixels to (Node 22's bundled zlib and a system zlib do), so two files with the
 * same content can differ in their compressed bytes, their stream lengths and their offsets.
 */
function contentOf(bytes: Uint8Array): { header: string; objects: { dict: string; stream: Uint8Array | null }[]; trailer: string } {
  // One character per byte, so a position in the text is the same position in the bytes.
  const text = new TextDecoder('latin1').decode(bytes)
  const objects: { dict: string; stream: Uint8Array | null }[] = []
  let at = text.indexOf('1 0 obj\n')
  const header = text.slice(0, at)
  for (let n = 1; text.startsWith(`${String(n)} 0 obj\n`, at); n += 1) {
    at += `${String(n)} 0 obj\n`.length
    const end = text.indexOf('\n', at)
    const line = text.slice(at, end)
    at = end + 1
    const stream = / \/Length (\d+) >>$/.exec(line)
    if (stream === null) {
      expect(text.startsWith('endobj\n', at)).toBe(true)
      at += 'endobj\n'.length
      objects.push({ dict: line, stream: null })
      continue
    }
    expect(text.startsWith('stream\n', at)).toBe(true)
    at += 'stream\n'.length
    const raw = bytes.subarray(at, at + Number(stream[1]))
    at += raw.length
    expect(text.startsWith('\nendstream\nendobj\n', at)).toBe(true)
    at += '\nendstream\nendobj\n'.length
    const dict = line.slice(0, stream.index)
    objects.push({ dict, stream: dict.includes('/FlateDecode') ? new Uint8Array(inflateSync(raw)) : new Uint8Array(raw) })
  }
  const trailer = /trailer\n(<<.*>>)\nstartxref\n/.exec(text.slice(at))?.[1] ?? ''
  return { header, objects, trailer }
}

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

  it('matches the committed sample files, so they are never stale, whichever zlib build compressed them', () => {
    for (const [file, deck] of [['water-cycle-accessible.pdf', accessibleDeck], ['water-cycle-with-problems.pdf', problemDeck]] as const) {
      const committed = contentOf(new Uint8Array(readFileSync(join(samples, file))))
      expect(committed.objects.length).toBeGreaterThan(10)
      expect(committed).toEqual(contentOf(writeDeck(deck)))
    }
  })
})
