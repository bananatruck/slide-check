// Writes the two synthetic sample decks to public/samples/.
// Usage: node scripts/make-samples.ts

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { accessibleDeck, problemDeck } from './lib/decks.ts'
import { writeDeck } from './lib/pdf-writer.ts'

const outDir = join(import.meta.dirname, '..', 'public', 'samples')
writeFileSync(join(outDir, 'water-cycle-accessible.pdf'), writeDeck(accessibleDeck))
writeFileSync(join(outDir, 'water-cycle-with-problems.pdf'), writeDeck(problemDeck))
console.log(`Wrote two sample decks to ${outDir}`)
