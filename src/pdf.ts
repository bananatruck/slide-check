// Loads pdf.js in the browser. Every file it needs is served from this site, so nothing is fetched
// from another origin and the app keeps working offline.

import { getDocument, GlobalWorkerOptions, OPS, type PDFDocumentLoadingTask, type PDFPageProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = workerUrl

const assets = `${import.meta.env.BASE_URL}pdfjs/`

export { OPS }

export function openPdf(data: Uint8Array): PDFDocumentLoadingTask {
  return getDocument({
    data,
    // Font names are needed to tell bold text from regular text.
    fontExtraProperties: true,
    // Standard fonts come from this site rather than the system, so rendered pixels are the same everywhere.
    useSystemFonts: false,
    standardFontDataUrl: `${assets}standard_fonts/`,
    wasmUrl: `${assets}wasm/`,
    iccUrl: `${assets}iccs/`,
    cMapUrl: `${assets}cmaps/`,
    cMapPacked: true,
    enableXfa: false,
  })
}

export function fontNameOf(page: PDFPageProxy) {
  return (loadedName: string): string | null => {
    if (!page.commonObjs.has(loadedName)) return null
    const font = page.commonObjs.get(loadedName) as { name?: unknown } | null
    return typeof font?.name === 'string' ? font.name : null
  }
}
