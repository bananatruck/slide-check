// The five checks. Each turns measured facts into findings that carry the measured value.

import { hex, relativeLuminance, type ColourSample, type Rect, type Rgb } from './contrast.ts'
import type { SlideFacts, SlideImage, TextLine } from './extract.ts'

export type CheckId = 'small-text' | 'low-contrast' | 'image-no-alt' | 'reading-order' | 'text-in-picture'

export const CHECK_NAMES: Readonly<Record<CheckId, string>> = {
  'small-text': 'Text too small',
  'low-contrast': 'Low contrast',
  'image-no-alt': 'Image with no text alternative',
  'reading-order': 'Reading order out of place',
  'text-in-picture': 'Text only in a picture',
}

export const CHECK_ORDER: readonly CheckId[] = ['small-text', 'low-contrast', 'image-no-alt', 'reading-order', 'text-in-picture']

export interface Finding {
  readonly check: CheckId
  /** Where on the slide, in slide points, when the finding has a place. */
  readonly box: Rect | null
  /** The text the finding is about, if any. */
  readonly text: string | null
  /** The measured value, in words. */
  readonly measured: string
  /** The measured value in a few words, drawn beside the finding's box on the slide picture. */
  readonly mark: string
  /** What the number means for a reader. */
  readonly detail: string
  /** How to fix it, in plain words, with the number to reach where there is one. */
  readonly fix: string
  /** True when the value is an estimate rather than read exactly from the file. */
  readonly estimate: boolean
  readonly colours?: { readonly text: Rgb; readonly background: Rgb }
}

export interface Settings {
  /** Smallest text size, in points on a standard 7.5 inch tall slide. */
  readonly minSize: number
}

export const DEFAULT_SETTINGS: Settings = { minSize: 18 }

/**
 * The smallest text size to use for what was typed in the setting, whose field allows min to max:
 * a number in that range as it is, one outside it brought to the nearer end, and the default when
 * nothing usable was typed. A size of 2 pt or 400 pt would otherwise be used as typed, unannounced.
 */
export function minSizeSetting(typed: string, min: number, max: number): number {
  const value = typed.trim() === '' ? Number.NaN : Number(typed)
  if (!Number.isFinite(value)) return DEFAULT_SETTINGS.minSize
  return Math.min(max, Math.max(min, value))
}

/** The height in points of a standard slide (7.5 inches); sizes are scaled to it. */
export const STANDARD_SLIDE_HEIGHT = 540

export interface SlideReport {
  readonly facts: SlideFacts
  readonly findings: readonly Finding[]
  /** Facts worth knowing that are not barriers, such as alt text to review or values that could not be measured. */
  readonly notes: readonly string[]
}

/** A number with at most one decimal, and none when it rounds to a whole number. */
export function fmt(n: number): string {
  const rounded = Math.round(n * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

/** Smallest text size on a printed handout page, in real points (clear print guidance asks for 12 to 14 pt). */
export const HANDOUT_MIN_SIZE = 12

/** A page taller than it is wide is a handout or a document page read in the hand, not a projected slide. */
export function isHandout(facts: Pick<SlideFacts, 'width' | 'height'>): boolean {
  return facts.height > facts.width
}

/**
 * Size scaled to a standard 7.5 inch tall slide, so a big page with big text is not flagged.
 * A portrait handout page is not scaled: it is read at its real size.
 */
export function equivalentSize(size: number, facts: Pick<SlideFacts, 'width' | 'height'>): number {
  if (isHandout(facts)) return size
  const shortSide = Math.min(facts.width, facts.height)
  return shortSide > 0 ? (size * STANDARD_SLIDE_HEIGHT) / shortSide : size
}

/** WCAG treats text of at least 18 pt, or 14 pt bold, as large; large text needs 3:1 instead of 4.5:1. */
export function isLargeText(equivalent: number, bold: boolean): boolean {
  return equivalent >= 18 || (bold && equivalent >= 14)
}

function quote(text: string): string {
  return text.length > 40 ? `${text.slice(0, 37)}...` : text
}

function ordinal(n: number): string {
  const tens = n % 100
  if (tens >= 11 && tens <= 13) return `${String(n)}th`
  return `${String(n)}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
}

function overlapsHorizontally(a: Rect, b: Rect): boolean {
  return Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0
}

/** True when line `upper` sits wholly above line `lower` on the slide and shares part of its column. */
export function isAboveInColumn(upper: Rect, lower: Rect): boolean {
  const tolerance = 0.1 * Math.min(upper.y1 - upper.y0, lower.y1 - lower.y0)
  return upper.y1 <= lower.y0 + tolerance && overlapsHorizontally(upper, lower)
}

/** Lines a screen reader reaches only after lines that sit below them in the same column. */
export function readLate(lines: readonly TextLine[]): { line: TextLine; before: TextLine[] }[] {
  const read = lines.filter((l) => l.readPosition !== null).sort((a, b) => (a.readPosition ?? 0) - (b.readPosition ?? 0))
  const late: { line: TextLine; before: TextLine[] }[] = []
  read.forEach((line, i) => {
    const before = read.slice(0, i).filter((earlier) => isAboveInColumn(line.box, earlier.box))
    if (before.length > 0) late.push({ line, before })
  })
  return late
}

/**
 * True when a line is drawn where a reader can see it: it has a size, and the rendered slide shows
 * ink in its box. Invisible text, such as the hidden text layer of a scanned slide, is neither
 * too small nor low in contrast; it is reported in a note instead.
 */
export function isPainted(line: TextLine, samples: ReadonlyMap<number, ColourSample>): boolean {
  const kind = samples.get(line.streamIndex)?.kind
  return line.size > 0 && kind !== 'no-ink' && kind !== 'empty'
}

function smallText(facts: SlideFacts, settings: Settings, samples: ReadonlyMap<number, ColourSample>): Finding[] {
  const standard = Math.abs(Math.min(facts.width, facts.height) - STANDARD_SLIDE_HEIGHT) < 0.5
  const handout = isHandout(facts)
  const minimum = handout ? HANDOUT_MIN_SIZE : settings.minSize
  return facts.lines.flatMap((line) => {
    if (!isPainted(line, samples)) return []
    const equivalent = equivalentSize(line.size, facts)
    if (equivalent >= minimum - 0.05) return []
    if (handout) {
      return [{
        check: 'small-text' as const,
        box: line.box,
        text: line.text,
        measured: `${fmt(line.size)} pt on a portrait page, judged as a printed handout; the minimum for handouts is ${fmt(HANDOUT_MIN_SIZE)} pt`,
        mark: `${fmt(line.size)} pt`,
        detail: 'Hard to read on paper for many readers, and on a phone.',
        fix: `Make this text at least ${fmt(HANDOUT_MIN_SIZE)} pt. Clear print guidance for printed documents asks for at least 12 pt, and 14 pt is better; or move the text to a separate page of notes.`,
        estimate: false,
      }]
    }
    const measured = standard
      ? `${fmt(line.size)} pt; the minimum set is ${fmt(settings.minSize)} pt`
      : `${fmt(line.size)} pt on this page size, like ${fmt(equivalent)} pt on a 7.5 inch tall slide; the minimum set is ${fmt(settings.minSize)} pt`
    return [{
      check: 'small-text' as const,
      box: line.box,
      text: line.text,
      measured,
      mark: `${fmt(line.size)} pt`,
      detail: 'Hard to read from the back of a room or on a phone.',
      fix: `Make this text at least ${standard ? `${fmt(settings.minSize)} pt` : `${fmt((settings.minSize * Math.min(facts.width, facts.height)) / STANDARD_SLIDE_HEIGHT)} pt on this page size (${fmt(settings.minSize)} pt on a 7.5 inch tall slide)`}. That is the minimum set under Settings (18 pt by default, a common rule of thumb for text projected in a room); or move the text to the speaker notes or a handout.`,
      estimate: false,
    }]
  })
}

function lowContrast(facts: SlideFacts, samples: ReadonlyMap<number, ColourSample>): { findings: Finding[]; unmeasured: number; busy: number } {
  const findings: Finding[] = []
  let unmeasured = 0
  let busy = 0
  for (const line of facts.lines) {
    if (!isPainted(line, samples)) continue
    const sample = samples.get(line.streamIndex)
    if (sample === undefined || sample.kind !== 'measured') {
      unmeasured += 1
      continue
    }
    if (sample.busyBackground) busy += 1
    const large = isLargeText(equivalentSize(line.size, facts), line.bold)
    const needed = large ? 3 : 4.5
    if (sample.ratio >= needed) continue
    // Rounded down, so a ratio that fails is never shown as the threshold it fails (4.497 as 4.50).
    // On a busy background the ratio varies along the line, so it gets one decimal and "about", and is the lowest found.
    const value = sample.busyBackground
      ? `about ${(Math.floor(sample.ratio * 10) / 10).toFixed(1)}:1 where the line has the least contrast`
      : `${(Math.floor(sample.ratio * 100) / 100).toFixed(2)}:1`
    const mark = value.replace(/ where.*$/, '')
    findings.push({
      check: 'low-contrast',
      box: line.box,
      text: line.text,
      measured: `${value}, text ${hex(sample.text)} on ${hex(sample.background)}; ${large ? 'large' : 'normal'} text needs ${fmt(needed)}:1`,
      mark,
      detail: sample.busyBackground
        ? 'Estimated from the rendered slide. The background behind this text is a picture, a gradient or more than one colour, so the ratio varies along the line; this is the lowest found.'
        : 'Estimated from the rendered slide by the WCAG 2 formula.',
      fix: contrastFix(sample.text, sample.background, mark, needed, large, facts),
      estimate: true,
      colours: { text: sample.text, background: sample.background },
    })
  }
  return { findings, unmeasured, busy }
}

/** Which way to move the colours: a text lighter than its background gets lighter still. */
function contrastFix(text: Rgb, background: Rgb, value: string, needed: number, large: boolean, facts: Pick<SlideFacts, 'width' | 'height'>): string {
  const lightText = relativeLuminance(text) > relativeLuminance(background)
  const way = lightText ? 'Make the text lighter or the background darker' : 'Make the text darker or the background lighter'
  // The sizes are those isLargeText applies, turned back into the points of this page.
  const factor = equivalentSize(1, facts)
  const sameUnits = Math.abs(factor - 1) < 0.001
  const sizes = sameUnits
    ? '18 pt or more, or 14 pt bold,'
    : `${fmt(18 / factor)} pt or more on this page size, or ${fmt(14 / factor)} pt bold (18 pt or 14 pt bold on a 7.5 inch tall slide),`
  const larger = large ? '' : ` Text of ${sizes} needs only 3:1.`
  return `This text measures ${value} and needs at least ${fmt(needed)}:1. ${way} until the ratio is at least ${fmt(needed)}:1, and check again.${larger}`
}

const IMAGE_FIX = 'In the slide software, add alt text to the picture: in PowerPoint and in Google Slides, right-click the picture and choose the alt text command. Say what the picture shows that matters for the lesson, in a sentence or two. If it is only decoration, mark it as decorative instead. The alt text reaches the PDF only if the PDF is exported with tags (in PowerPoint, the PDF option "Document structure tags for accessibility"), so export again with tags turned on.'

function imageFinding(image: SlideImage, tagged: boolean): Finding {
  let measured: string
  let detail: string
  if (!tagged) {
    measured = 'This page has no structure tags, so no image on it can carry a text alternative'
    detail = 'A screen reader user hears nothing, or only "image", here.'
  } else if (!image.inTag) {
    measured = 'This image is outside the tags: it has no /Alt text and is not marked as decoration'
    detail = 'Screen readers usually skip content outside the tags, so if this picture carries meaning, that meaning is lost.'
  } else {
    measured = image.emptyAlt ? 'The tag around this image has an empty /Alt' : 'This image is inside a tag with no /Alt text'
    detail = 'A screen reader user hears nothing, or only "image", here.'
  }
  return { check: 'image-no-alt', box: image.box, text: null, measured, mark: 'No alt text', detail, fix: IMAGE_FIX, estimate: false }
}

function readingOrder(facts: SlideFacts): Finding[] {
  const readCount = facts.lines.filter((l) => l.readPosition !== null).length
  const source = facts.tagged ? 'the tag order' : 'the order the text is written in the file (this page has no tags)'
  return readLate(facts.lines).map(({ line, before }) => ({
    check: 'reading-order' as const,
    box: line.box,
    text: line.text,
    mark: `Read ${ordinal((line.readPosition ?? 0) + 1)} of ${String(readCount)}`,
    measured: `Read ${ordinal((line.readPosition ?? 0) + 1)} of ${String(readCount)}, after ${String(before.length)} line${before.length === 1 ? '' : 's'} below it in the same column`,
    detail: `A screen reader follows ${source}.`,
    fix: `Move "${quote(line.text)}" before "${quote(before[0]?.text ?? '')}" in the slide's reading order (in PowerPoint, the Reading Order pane), then export the PDF again.`,
    estimate: false,
  }))
}

function textInPicture(facts: SlideFacts): Finding[] {
  const readable = facts.lines.filter((l) => !l.artifact)
  const pictures = facts.images.filter((i) => i.status !== 'decorative')
  if (readable.length > 0 || pictures.length === 0) return []
  const largest = [...pictures].sort((a, b) => (b.box.x1 - b.box.x0) * (b.box.y1 - b.box.y0) - (a.box.x1 - a.box.x0) * (a.box.y1 - a.box.y0))[0] as SlideImage
  const area = ((largest.box.x1 - largest.box.x0) * (largest.box.y1 - largest.box.y0)) / (facts.width * facts.height)
  return [{
    check: 'text-in-picture',
    box: largest.box,
    text: null,
    mark: facts.lines.length === 0 ? 'No text layer' : 'No readable text',
    measured: `${facts.lines.length === 0 ? 'No text layer on this slide' : `No readable text on this slide: ${facts.lines.length === 1 ? 'its only line of text is' : `all ${String(facts.lines.length)} lines of text are`} marked as decoration`}; ${String(pictures.length)} picture${pictures.length === 1 ? '' : 's'}, the largest covering ${String(Math.round(area * 100))}% of the slide`,
    detail: 'Any words on this slide are pixels, so a screen reader cannot read them, nobody can search or copy them, and they blur when enlarged. This tool does not read the picture itself, so it cannot say whether it holds words.',
    fix: 'Type the words as real text on the slide, in a text box, and keep the picture only for what is not words. If the picture must stay as it is, such as a photo of a whiteboard, give it alt text that carries its words.',
    estimate: false,
  }]
}

/** Runs every check on one slide. `samples` maps a line's stream index to its measured colours. */
export function checkSlide(facts: SlideFacts, samples: ReadonlyMap<number, ColourSample>, settings: Settings): SlideReport {
  const contrast = lowContrast(facts, samples)
  const findings = [
    ...smallText(facts, settings, samples),
    ...contrast.findings,
    ...facts.images.filter((i) => i.status === 'undescribed').map((i) => imageFinding(i, facts.tagged)),
    ...readingOrder(facts),
    ...textInPicture(facts),
  ]
  const notes: string[] = []
  for (const image of facts.images) {
    // The whole alt text is shown: a person can only judge what they can read in full.
    if (image.status === 'described' && image.alt !== null) notes.push(`An image has this alt text, which only a person can judge: "${image.alt}"`)
  }
  const outside = facts.tagged ? facts.lines.filter((l) => !l.artifact && l.readPosition === null).length : 0
  if (outside > 0) notes.push(`${String(outside)} line${outside === 1 ? ' of text is' : 's of text are'} outside the tags and not marked as decoration, so a screen reader may skip ${outside === 1 ? 'it' : 'them'}.`)
  if (findings.some((f) => f.check === 'reading-order')) {
    const sequence = facts.lines
      .filter((l) => l.readPosition !== null)
      .sort((a, b) => (a.readPosition ?? 0) - (b.readPosition ?? 0))
      .map((l, i) => `${String(i + 1)}. "${l.text.length > 40 ? `${l.text.slice(0, 37)}...` : l.text}"`)
    notes.push(`A screen reader gets this slide's text in this order: ${sequence.join(' ')}`)
  }
  const decorative = facts.images.filter((i) => i.status === 'decorative').length
  if (decorative > 0) notes.push(`${String(decorative)} image${decorative === 1 ? ' is' : 's are'} marked as decoration by the file, so a screen reader skips ${decorative === 1 ? 'it' : 'them'}.`)
  const hidden = facts.lines.filter((l) => !isPainted(l, samples)).length
  if (hidden > 0) notes.push(`${hidden === 1 ? '1 line of text is' : `${String(hidden)} lines of text are`} in the file but not visible on the slide (zero size, or no ink in the rendered pixels, as in the hidden text layer of scanned slides), so ${hidden === 1 ? 'its' : 'their'} size and contrast were not judged.`)
  if (contrast.unmeasured > 0) notes.push(`Contrast could not be measured for ${String(contrast.unmeasured)} line${contrast.unmeasured === 1 ? '' : 's'}.`)
  if (contrast.busy > 0) notes.push(`${String(contrast.busy)} line${contrast.busy === 1 ? ' sits' : 's sit'} on a picture, a gradient or more than one colour; ${contrast.busy === 1 ? 'its' : 'their'} contrast is the lowest found along the line.`)
  if (isHandout(facts) && facts.lines.length > 0) notes.push(`This page is portrait, so it is judged as a printed handout: text at its real size, with a minimum of ${fmt(HANDOUT_MIN_SIZE)} pt instead of the slide minimum.`)
  if (facts.lines.length === 0 && facts.images.length === 0) notes.push('This slide has no text and no pictures.')
  return { facts, findings, notes }
}
