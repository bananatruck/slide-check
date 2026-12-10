// Builds the companion text version of a deck: one heading per slide, the slide's text in a
// sensible reading order, and every non-decorative picture with its alt text or a marker.

import { CHECK_NAMES, isAboveInColumn, type Finding } from './checks.ts'
import type { Rect } from './contrast.ts'
import type { DeckBarrier } from './deck.ts'
import type { DeckFacts, SlideFacts, SlideImage, TextLine } from './extract.ts'

export type Block =
  | { readonly kind: 'line'; readonly text: string; readonly bullet: boolean }
  | { readonly kind: 'image'; readonly alt: string | null }

export interface CompanionSlide {
  readonly number: number
  readonly title: string | null
  readonly blocks: readonly Block[]
  /** True when the order here differs from the order a screen reader gets from the file. */
  readonly reordered: boolean
}

export interface Companion {
  readonly title: string
  readonly language: string
  readonly slides: readonly CompanionSlide[]
}

/** The barriers found, for an appendix that tells the deck's author what to fix. */
export interface AuthorFixes {
  readonly deck: readonly DeckBarrier[]
  readonly slides: readonly { readonly number: number; readonly findings: readonly Finding[] }[]
}

const AUTHOR_HEADING = 'For the author: barriers found and how to fix them'
const NOTHING_FOUND = 'These checks found no barriers in this deck.'

// A word split across two lines: a lower-case letter and a hyphen end one line, and the next line in
// the same column starts with a lower-case letter. A compound split at its own hyphen ("run-" and
// "off") loses the hyphen this way; that is rarer in slide text than a word broken by hyphenation.
const SPLIT_END = /\p{Ll}-$/u
const SPLIT_START = /^\p{Ll}/u

const BULLET = /^[-•▪●◦–*]\s+/

/**
 * Orders lines the way the file does (tag order or content order), except that a line that sits
 * above another line in the same column always comes first. Ties keep the file's order.
 */
export function companionOrder(lines: readonly TextLine[]): TextLine[] {
  const read = lines.filter((l) => !l.artifact)
  const rank = (l: TextLine): number => (l.readPosition === null ? Number.MAX_SAFE_INTEGER / 2 + l.streamIndex : l.readPosition)
  const pending = [...read].sort((a, b) => rank(a) - rank(b))
  // For each line, how many unplaced lines sit above it in its column. Counting once and updating
  // as lines are placed keeps a slide with thousands of lines to n squared steps rather than n cubed.
  const blockers = pending.map((candidate) => pending.filter((other) => other !== candidate && isAboveInColumn(other.box, candidate.box)).length)
  const placed = pending.map(() => false)
  const out: TextLine[] = []
  for (let step = 0; step < pending.length; step += 1) {
    // The first line in file order that has no unplaced line above it in its column.
    let index = blockers.findIndex((count, i) => count === 0 && !placed[i])
    // Boxes of zero height can sit "above" each other; then the file's order decides.
    if (index === -1) index = placed.indexOf(false)
    const next = pending[index] as TextLine
    placed[index] = true
    out.push(next)
    pending.forEach((other, i) => {
      if (!placed[i] && isAboveInColumn(next.box, other.box)) blockers[i] = (blockers[i] ?? 1) - 1
    })
  }
  return out
}

function overlapsColumn(a: Rect, b: Rect): boolean {
  return Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0
}

export function companionSlide(facts: SlideFacts): CompanionSlide {
  const ordered = companionOrder(facts.lines)
  const fileOrder = [...facts.lines].filter((l) => !l.artifact).sort((a, b) => (a.readPosition ?? Infinity) - (b.readPosition ?? Infinity))
  const reordered = ordered.some((line, i) => line !== fileOrder[i])

  // The title is the first line among those with the largest size.
  const largest = Math.max(0, ...ordered.map((l) => l.size))
  const titleLine = ordered.find((l) => l.size === largest) ?? null
  // Each block keeps the first line it came from, for placing pictures.
  const rest: TextLine[] = []
  const blocks: Block[] = []
  const pictures = facts.images.filter((i) => i.status !== 'decorative')
  // A picture goes before the first remaining line that starts below the picture's top in its column.
  const placesBefore = (image: SlideImage, l: TextLine): boolean => l.box.y0 >= image.box.y0 && overlapsColumn(l.box, image.box)
  // A word split across two lines is not joined when a picture would go between them.
  const pictureBefore = (l: TextLine): boolean => pictures.some((image) => placesBefore(image, l) && !rest.some((r) => placesBefore(image, r)))
  for (const l of ordered) {
    if (l === titleLine) continue
    const bullet = BULLET.test(l.text)
    const text = l.text.replace(BULLET, '')
    const previous = blocks[blocks.length - 1]
    const previousLine = rest[rest.length - 1]
    if (!bullet && previous?.kind === 'line' && previousLine !== undefined && SPLIT_END.test(previous.text) && SPLIT_START.test(text) && overlapsColumn(previousLine.box, l.box) && !pictureBefore(l)) {
      blocks[blocks.length - 1] = { ...previous, text: previous.text.slice(0, -1) + text }
      continue
    }
    rest.push(l)
    blocks.push({ kind: 'line', text, bullet })
  }

  const inserts = pictures.map((image) => {
    const at = rest.findIndex((l) => placesBefore(image, l))
    return { at: at === -1 ? rest.length : at, block: { kind: 'image', alt: image.alt } as const }
  })
  const merged: Block[] = []
  blocks.forEach((block, i) => {
    for (const insert of inserts) if (insert.at === i) merged.push(insert.block)
    merged.push(block)
  })
  for (const insert of inserts) if (insert.at === blocks.length) merged.push(insert.block)

  return { number: facts.pageNumber, title: titleLine?.text ?? null, blocks: merged, reordered }
}

/**
 * The deck's language as a BCP 47 tag for the text version's lang attribute, or "und" (undetermined)
 * when the file declares none or something that is not one, such as "English". A screen reader picks
 * its voice from this attribute and cannot use a value that is not a tag. The underscore form some
 * software writes for locales ("pt_BR") is read as its hyphen form.
 */
export function languageTag(language: string | null): string {
  if (language === null) return 'und'
  try {
    const [tag] = Intl.getCanonicalLocales(language.replace(/_/g, '-'))
    // A language subtag of two or three letters (ISO 639); longer ones are reserved or unused.
    return tag !== undefined && /^[a-z]{2,3}(-|$)/.test(tag) ? tag : 'und'
  } catch {
    return 'und'
  }
}

export function buildCompanion(deck: DeckFacts, slides: readonly SlideFacts[], fileName: string): Companion {
  return {
    title: deck.title ?? fileName.replace(/\.pdf$/i, ''),
    language: languageTag(deck.language),
    slides: slides.map(companionSlide),
  }
}

/**
 * The start of a download's file name, taken from the deck's file name: letters, combining marks and
 * digits of any script are kept, so "Física 1.pdf" does not become "F-sica-1", and each run of
 * anything else is one hyphen. No leading dot, which would hide the file on some systems.
 */
export function downloadBase(fileName: string): string {
  const base = fileName
    .replace(/\.pdf$/i, '')
    .replace(/[^\p{L}\p{M}\p{N}._-]+/gu, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
  return base === '' ? 'slides' : base
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)
}

const NO_ALT = 'Picture with no text alternative in the file.'
const ORDER_NOTE = 'Text order on each slide follows the file, except that a line that sits above another line in the same column comes first. Slides where this changed the order are marked.'

/** Text from the PDF, escaped, in an element that takes its own direction from its first strong letter. */
function isolated(text: string): string {
  return `<span dir="auto">${escapeHtml(text)}</span>`
}

function slideHeading(slide: CompanionSlide): string {
  return slide.title === null ? `Slide ${String(slide.number)}` : `Slide ${String(slide.number)}: ${slide.title}`
}

function authorHtml(fixes: AuthorFixes): string {
  const parts = [`<section>\n<h2>${AUTHOR_HEADING}</h2>`]
  const slides = fixes.slides.filter((s) => s.findings.length > 0)
  if (fixes.deck.length === 0 && slides.length === 0) parts.push(`<p>${NOTHING_FOUND}</p>`)
  if (fixes.deck.length > 0) {
    parts.push('<h3>The deck as a whole</h3>\n<ul>')
    for (const b of fixes.deck) parts.push(`<li><strong>${escapeHtml(b.name)}:</strong> ${escapeHtml(b.detail)}</li>`)
    parts.push('</ul>')
  }
  for (const slide of slides) {
    parts.push(`<h3>Slide ${String(slide.number)}</h3>\n<ol>`)
    for (const f of slide.findings) {
      const quoted = f.text === null ? '' : `: ${isolated(`"${f.text}"`)}`
      parts.push(`<li>\n<p><strong>${CHECK_NAMES[f.check]}</strong>${f.estimate ? ' (estimate)' : ''}${quoted}</p>\n<p><strong>Measured:</strong> ${escapeHtml(f.measured)}</p>\n<p><strong>How to fix it:</strong> ${escapeHtml(f.fix)}</p>\n</li>`)
    }
    parts.push('</ol>')
  }
  parts.push('</section>')
  return parts.join('\n')
}

function authorText(fixes: AuthorFixes): string[] {
  const out = ['', '', AUTHOR_HEADING, '']
  const slides = fixes.slides.filter((s) => s.findings.length > 0)
  if (fixes.deck.length === 0 && slides.length === 0) out.push(NOTHING_FOUND)
  if (fixes.deck.length > 0) {
    out.push('The deck as a whole')
    for (const b of fixes.deck) out.push(`- ${b.name}: ${b.detail}`)
  }
  for (const slide of slides) {
    out.push('', `Slide ${String(slide.number)}`)
    slide.findings.forEach((f, i) => {
      out.push(`${String(i + 1)}. ${CHECK_NAMES[f.check]}${f.estimate ? ' (estimate)' : ''}${f.text === null ? '' : `: "${f.text}"`}`, `   Measured: ${f.measured}`, `   How to fix it: ${f.fix}`)
    })
  }
  return out
}

export function companionHtml(companion: Companion, sourceName: string, fixes?: AuthorFixes): string {
  const parts: string[] = []
  for (const slide of companion.slides) {
    // Text from the PDF takes its own direction (dir="auto") in an element apart from the English
    // label before it; on the whole line, the label's first letter would set the direction.
    const title = slide.title === null ? '' : `: ${isolated(slide.title)}`
    parts.push(`<section>\n<h2>Slide ${String(slide.number)}${title}</h2>`)
    if (slide.reordered) parts.push('<p><em>Reading order fixed for this slide: lines above come before lines below them.</em></p>')
    if (slide.title === null && !slide.blocks.some((b) => b.kind === 'line')) parts.push('<p>This slide has no text a screen reader can read.</p>')
    let inList = false
    for (const block of slide.blocks) {
      const isItem = block.kind === 'line' && block.bullet
      if (isItem && !inList) parts.push('<ul>')
      if (!isItem && inList) parts.push('</ul>')
      inList = isItem
      if (block.kind === 'image') parts.push(`<p><strong>Picture:</strong> ${block.alt === null ? NO_ALT : isolated(block.alt)}</p>`)
      else if (block.bullet) parts.push(`<li dir="auto">${escapeHtml(block.text)}</li>`)
      else parts.push(`<p dir="auto">${escapeHtml(block.text)}</p>`)
    }
    if (inList) parts.push('</ul>')
    parts.push('</section>')
  }
  if (fixes !== undefined) parts.push(authorHtml(fixes))
  return `<!DOCTYPE html>
<html lang="${escapeHtml(companion.language)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(companion.title)} (text version)</title>
<style>
body { font: 1.25rem/1.6 system-ui, sans-serif; max-width: 42rem; margin: 0 auto; padding: 1rem; color: #111; background: #fff; }
h2 { margin-top: 2.5rem; border-top: 2px solid #111; padding-top: 1rem; }
@media (prefers-color-scheme: dark) { body { color: #f2f2f2; background: #111; } h2 { border-color: #f2f2f2; } }
</style>
</head>
<body>
<main>
<h1 dir="auto">${escapeHtml(companion.title)} (text version)</h1>
<p>Made by Slide Check from ${escapeHtml(sourceName)}. ${escapeHtml(ORDER_NOTE)}</p>
${parts.join('\n')}
</main>
</body>
</html>
`
}

export function companionText(companion: Companion, sourceName: string, fixes?: AuthorFixes): string {
  const out: string[] = [`${companion.title} (text version)`, '', `Made by Slide Check from ${sourceName}. ${ORDER_NOTE}`]
  for (const slide of companion.slides) {
    out.push('', '', slideHeading(slide), '')
    if (slide.reordered) out.push('(Reading order fixed for this slide: lines above come before lines below them.)')
    if (slide.title === null && !slide.blocks.some((b) => b.kind === 'line')) out.push('This slide has no text a screen reader can read.')
    for (const block of slide.blocks) {
      if (block.kind === 'image') out.push(`Picture: ${block.alt ?? NO_ALT}`)
      else out.push(block.bullet ? `- ${block.text}` : block.text)
    }
  }
  if (fixes !== undefined) out.push(...authorText(fixes))
  return out.join('\n') + '\n'
}
