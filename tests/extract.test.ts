// Extraction from small hand-written PDFs, for page settings the sample decks do not use.

import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { equivalentSize } from '../src/checks.ts'
import { extractPage, type SlideFacts } from '../src/extract.ts'
import { openPdf } from './helpers/node-pdf.ts'

/** A one-page PDF with a 480 by 270 point media box, the given page entries and content stream. */
function onePage(pageEntries: string, content: string): Uint8Array {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 480 270] ${pageEntries} /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${String(content.length)} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let out = '%PDF-1.6\n'
  const offsets: number[] = []
  objects.forEach((body, i) => {
    offsets.push(out.length)
    out += `${String(i + 1)} 0 obj\n${body}\nendobj\n`
  })
  const xref = out.length
  out += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`
  return new TextEncoder().encode(out)
}

async function facts(pageEntries: string, content: string): Promise<SlideFacts> {
  const { doc, close } = await openPdf(onePage(pageEntries, content))
  const page = await doc.getPage(1)
  const result = await extractPage(page, { ops: OPS, fontNameOf: () => null })
  await close()
  return result
}

const HELLO = 'BT /F1 12 Tf 40 200 Td (Hello world) Tj ET'

describe('text size on pages with unusual settings', () => {
  it('counts /UserUnit, so 12 units on a page of 2 point units is 24 pt', async () => {
    const page = await facts('/UserUnit 2', HELLO)
    expect([page.width, page.height]).toEqual([960, 540])
    expect(page.lines.map((l) => [l.text, l.size])).toEqual([['Hello world', 24]])
    expect(equivalentSize(page.lines[0]?.size ?? 0, page)).toBe(24)
  })
})
