// Barriers that belong to the whole file rather than to one slide.

import type { DeckFacts } from './extract.ts'

export interface DeckBarrier {
  readonly name: string
  readonly detail: string
}

export function deckBarriers(deck: DeckFacts, anyPageTagged: boolean): DeckBarrier[] {
  const out: DeckBarrier[] = []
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
