// Opens a PDF with the pdf.js legacy build in Node, with the same options the browser uses.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { extractDeck, extractPage, type DeckFacts, type SlideFacts } from '../../src/extract.ts'

const root = join(import.meta.dirname, '..', '..')

export function samplePath(name: string): string {
  return join(root, 'public', 'samples', name)
}

export async function openPdf(bytes: Uint8Array): Promise<{ doc: PDFDocumentProxy; close: () => Promise<void> }> {
  const task = getDocument({
    data: bytes,
    fontExtraProperties: true,
    standardFontDataUrl: join(root, 'node_modules', 'pdfjs-dist', 'standard_fonts') + '/',
    cMapUrl: join(root, 'node_modules', 'pdfjs-dist', 'cmaps') + '/',
    cMapPacked: true,
    verbosity: 0,
  })
  const doc = await task.promise
  return { doc, close: () => task.destroy() }
}

export function fontNameOf(page: PDFPageProxy) {
  return (loadedName: string): string | null => {
    if (!page.commonObjs.has(loadedName)) return null
    const font = page.commonObjs.get(loadedName) as { name?: unknown } | null
    return typeof font?.name === 'string' ? font.name : null
  }
}

export async function analyseFile(path: string): Promise<{ deck: DeckFacts; slides: SlideFacts[] }> {
  const { doc, close } = await openPdf(new Uint8Array(readFileSync(path)))
  const slides: SlideFacts[] = []
  for (let n = 1; n <= doc.numPages; n += 1) {
    const page = await doc.getPage(n)
    slides.push(await extractPage(page, { ops: OPS, fontNameOf: fontNameOf(page) }))
  }
  const deck = await extractDeck(doc)
  await close()
  return { deck, slides }
}
