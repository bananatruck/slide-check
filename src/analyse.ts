// Runs the whole analysis of one deck in the browser: extract, render, measure, check.

import { checkSlide, type Settings, type SlideReport } from './checks.ts'
import type { ColourSample } from './contrast.ts'
import { extractDeck, extractPage, type DeckFacts, type SlideFacts } from './extract.ts'
import { fontNameOf, openPdf, OPS } from './pdf.ts'
import { measureContrast, renderSlide, shrink, thumbnail, type Rendered } from './render.ts'

export interface AnalysedSlide {
  readonly facts: SlideFacts
  readonly samples: ReadonlyMap<number, ColourSample>
  readonly rendered: Rendered
}

export interface AnalysedDeck {
  readonly fileName: string
  readonly deck: DeckFacts
  readonly slides: readonly AnalysedSlide[]
}

export interface CheckedSlide {
  readonly report: SlideReport
  readonly thumbnail: string
}

export async function analyse(data: Uint8Array, fileName: string, onProgress: (done: number, total: number) => void): Promise<AnalysedDeck> {
  const task = openPdf(data)
  try {
    const doc = await task.promise
    const deck = await extractDeck(doc)
    const slides: AnalysedSlide[] = []
    for (let n = 1; n <= doc.numPages; n += 1) {
      onProgress(n - 1, doc.numPages)
      const page = await doc.getPage(n)
      const facts = await extractPage(page, { ops: OPS, fontNameOf: fontNameOf(page) })
      const rendered = await renderSlide(page)
      const samples = measureContrast(facts, rendered)
      slides.push({ facts, samples, rendered: shrink(rendered) })
      page.cleanup()
    }
    onProgress(doc.numPages, doc.numPages)
    return { fileName, deck, slides }
  } finally {
    await task.destroy()
  }
}

/** Applies the checks with the current settings. Cheap, so it runs again whenever a setting changes. */
export function checkDeck(analysed: AnalysedDeck, settings: Settings): CheckedSlide[] {
  return analysed.slides.map((slide) => {
    const report = checkSlide(slide.facts, slide.samples, settings)
    return { report, thumbnail: thumbnail(slide.rendered, report.findings, slide.facts) }
  })
}
