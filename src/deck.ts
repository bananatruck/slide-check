// Barriers that belong to the whole file rather than to one slide.

import type { DeckFacts, SlideFacts } from './extract.ts'

export interface DeckBarrier {
  readonly name: string
  readonly detail: string
}

export function deckBarriers(deck: DeckFacts, slides: readonly SlideFacts[]): DeckBarrier[] {
  const out: DeckBarrier[] = []
  const anyPageTagged = slides.some((s) => s.tagged)
  const lineCount = slides.reduce((n, s) => n + s.lines.length, 0)
  if (lineCount > 0 && slides.every((s) => s.lines.every((l) => l.artifact))) {
    out.push({
      name: 'No readable text',
      detail: `All the text in this deck (${String(lineCount)} line${lineCount === 1 ? '' : 's'}) is marked as decoration (an Artifact) in the file, so a screen reader skips all of it. That is right for page numbers and repeated headers, but it means the words of the slides themselves are pictures or drawn shapes, as in scanned slides, or were marked as decoration by mistake. Export again from the slide software as a PDF with real, tagged text.`,
    })
  } else if (slides.length > 0 && lineCount === 0) {
    out.push({
      name: 'No text layer',
      detail: `None of the ${String(slides.length)} slide${slides.length === 1 ? '' : 's'} has a text layer, so every word in this deck is a picture or a drawn shape: a screen reader can read none of it, and the text size, contrast and reading order checks have nothing to measure. This happens with scanned slides and with exports that turn text into pictures or outlines. Export again from the slide software as a PDF with real text.`,
    })
  }
  if (!deck.marked && !anyPageTagged) {
    out.push({
      name: 'No tags',
      detail: 'The PDF has no structure tags, so a screen reader guesses headings, lists and reading order, and no picture can carry alt text. Export with "Document structure tags for accessibility" (PowerPoint) or the equivalent option turned on.',
    })
  }
  if (deck.language === null) {
    out.push({
      name: 'No document language',
      detail: 'The file does not say what language it is in, so a screen reader may read it with the wrong voice and pronunciation. Set the language in the slide software before exporting.',
    })
  }
  if (deck.title === null) {
    out.push({
      name: 'No title',
      detail: 'The file has no title, so readers and screen readers show only the file name. Set the title in the document properties before exporting.',
    })
  }
  return out
}
