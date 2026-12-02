// Extraction from small hand-written PDFs, for page settings the sample decks do not use.

import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { equivalentSize } from '../src/checks.ts'
import { extractDeck, extractPage, type SlideFacts } from '../src/extract.ts'
import { openPdf } from './helpers/node-pdf.ts'

/** A one-page PDF with a 480 by 270 point media box, the given page entries and content stream. */
function onePage(pageEntries: string, content: string, catalogEntries = '', extraObjects: readonly string[] = [], font = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'): Uint8Array {
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R ${catalogEntries} >>`,
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 480 270] ${pageEntries} /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${String(content.length)} >>\nstream\n${content}\nendstream`,
    font,
    ...extraObjects,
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

  it('reads the size on a rotated page, and judges it by its shape as shown', async () => {
    const page = await facts('/Rotate 90', HELLO)
    expect([page.width, page.height]).toEqual([270, 480])
    expect(page.lines.map((l) => [l.text, l.size])).toEqual([['Hello world', 12]])
    // Unrotated, the 480 by 270 page is a slide and its short side stands for 7.5 inches (24 pt).
    // Shown upright it is 270 wide and 480 tall, a portrait page read at its real size.
    expect(equivalentSize(12, { width: 480, height: 270 })).toBe(24)
    expect(equivalentSize(12, page)).toBe(12)
  })

  it('multiplies the font size by the text matrix and by the transform it is drawn under', async () => {
    const byTextMatrix = await facts('', 'BT /F1 6 Tf 2 0 0 2 40 200 Tm (Scaled by Tm) Tj ET')
    const byTransform = await facts('', 'q 3 0 0 3 0 0 cm BT /F1 4 Tf 10 60 Td (Scaled by cm) Tj ET Q')
    expect(byTextMatrix.lines.map((l) => [l.text, l.size])).toEqual([['Scaled by Tm', 12]])
    expect(byTransform.lines.map((l) => [l.text, l.size])).toEqual([['Scaled by cm', 12]])
  })
})

describe('vertical text', () => {
  it('boxes a run of vertical text as a column below its starting point, so its size and contrast are read where it is drawn', async () => {
    // Four glyphs of a vertical Japanese font at 20 pt, starting at x 200, y 240. Each glyph is drawn
    // centred on the pen and below it, one em per glyph (the PDF default position vector).
    const japanese = '<< /Type /Font /Subtype /Type0 /BaseFont /HeiseiMin-W3 /Encoding /Identity-V /DescendantFonts [6 0 R] >>'
    const bytes = onePage('', 'BT /F1 20 Tf 1 0 0 1 200 240 Tm <0030003100320033> Tj ET', '', [
      '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HeiseiMin-W3 /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /FontDescriptor 7 0 R /DW 1000 >>',
      '<< /Type /FontDescriptor /FontName /HeiseiMin-W3 /Flags 4 /FontBBox [0 -141 1000 859] /ItalicAngle 0 /Ascent 859 /Descent -141 /CapHeight 700 /StemV 80 >>',
    ], japanese)
    const page = await (async () => {
      const { doc, close } = await openPdf(bytes)
      const result = await extractPage(await doc.getPage(1), { ops: OPS, fontNameOf: () => null })
      await close()
      return result
    })()
    expect(page.lines.map((l) => [l.size, l.box])).toEqual([[20, { x0: 190, y0: 30, x1: 210, y1: 110 }]])
  })
})

describe('pictures drawn by annotations', () => {
  it('boxes a picture in a stamp annotation where the annotation sits on the page', async () => {
    // A stamp at x 300 to 400 and y 100 to 200 whose appearance draws a picture over its whole 50 by 50 box.
    const form = 'q 50 0 0 50 0 0 cm /Im1 Do Q'
    const bytes = onePage('/Annots [6 0 R]', HELLO, '', [
      '<< /Type /Annot /Subtype /Stamp /Rect [300 100 400 200] /F 4 /AP << /N 7 0 R >> >>',
      `<< /Type /XObject /Subtype /Form /BBox [0 0 50 50] /Resources << /XObject << /Im1 8 0 R >> >> /Length ${String(form.length)} >>\nstream\n${form}\nendstream`,
      '<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 1 >>\nstream\nA\nendstream',
    ])
    const { doc, close } = await openPdf(bytes)
    const page = await extractPage(await doc.getPage(1), { ops: OPS, fontNameOf: () => null })
    await close()
    // The page is 270 points tall, so y 100 to 200 is 70 to 170 from the top.
    expect(page.images.map((i) => i.box)).toEqual([{ x0: 300, y0: 70, x1: 400, y1: 170 }])
  })

  it('applies the appearance form matrix before the placement on the page', async () => {
    // The same picture, with a form /Matrix that shifts it by 10: the picture still fills the stamp.
    const form = 'q 50 0 0 50 0 0 cm /Im1 Do Q'
    const bytes = onePage('/Annots [6 0 R]', HELLO, '', [
      '<< /Type /Annot /Subtype /Stamp /Rect [300 100 400 200] /F 4 /AP << /N 7 0 R >> >>',
      `<< /Type /XObject /Subtype /Form /BBox [0 0 50 50] /Matrix [1 0 0 1 10 10] /Resources << /XObject << /Im1 8 0 R >> >> /Length ${String(form.length)} >>\nstream\n${form}\nendstream`,
      '<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 1 >>\nstream\nA\nendstream',
    ])
    const { doc, close } = await openPdf(bytes)
    const page = await extractPage(await doc.getPage(1), { ops: OPS, fontNameOf: () => null })
    await close()
    expect(page.images.map((i) => i.box)).toEqual([{ x0: 300, y0: 70, x1: 400, y1: 170 }])
  })
})

describe('deck facts', () => {
  it('reads the title from the XMP metadata when the Info dictionary has none', async () => {
    const xmp = '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">Made-up lesson in XMP</rdf:li></rdf:Alt></dc:title></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>'
    const bytes = onePage('', HELLO, '/Metadata 6 0 R /Lang (en-GB)', [`<< /Type /Metadata /Subtype /XML /Length ${String(xmp.length)} >>\nstream\n${xmp}\nendstream`])
    const { doc, close } = await openPdf(bytes)
    const deck = await extractDeck(doc)
    await close()
    expect(deck).toEqual({ pageCount: 1, title: 'Made-up lesson in XMP', language: 'en-GB', marked: false })
  })
})
