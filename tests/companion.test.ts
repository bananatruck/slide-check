import { beforeAll, describe, expect, it } from 'vitest'
import type { Finding } from '../src/checks.ts'
import { buildCompanion, companionHtml, companionOrder, companionSlide, companionText, downloadBase, type AuthorFixes, type Companion } from '../src/companion.ts'
import type { Rect } from '../src/contrast.ts'
import type { DeckFacts, SlideFacts, TextLine } from '../src/extract.ts'
import { analyseFile, samplePath } from './helpers/node-pdf.ts'

function line(streamIndex: number, text: string, box: Rect, extra: Partial<TextLine> = {}): TextLine {
  return { streamIndex, text, box, size: 24, bold: false, fontName: null, artifact: false, readPosition: streamIndex, ...extra }
}

describe('companion reading order', () => {
  it('moves a title read last to the front and keeps the rest in file order', () => {
    const lines = [
      line(0, 'Point one', { x0: 60, y0: 150, x1: 600, y1: 180 }),
      line(1, 'Point two', { x0: 60, y0: 200, x1: 600, y1: 230 }),
      line(2, 'Title', { x0: 60, y0: 54, x1: 300, y1: 98 }, { size: 40 }),
    ]
    expect(companionOrder(lines).map((l) => l.text)).toEqual(['Title', 'Point one', 'Point two'])
  })

  it('keeps a two-column slide column by column, as the file orders it', () => {
    const lines = [
      line(0, 'Title', { x0: 60, y0: 54, x1: 900, y1: 98 }),
      line(1, 'Left head', { x0: 60, y0: 160, x1: 260, y1: 196 }),
      line(2, 'Left body', { x0: 60, y0: 218, x1: 400, y1: 245 }),
      line(3, 'Right head', { x0: 520, y0: 160, x1: 720, y1: 196 }),
      line(4, 'Right body', { x0: 520, y0: 218, x1: 860, y1: 245 }),
    ]
    expect(companionOrder(lines).map((l) => l.text)).toEqual(['Title', 'Left head', 'Left body', 'Right head', 'Right body'])
  })

  it('orders a slide with thousands of text lines without stalling the page', () => {
    // Read bottom to top, the worst case for the rule; one line per 0.2 pt, as in a dense table or a scanned text layer.
    const n = 3000
    const lines = Array.from({ length: n }, (_, i) => line(i, `Row ${String(n - 1 - i)}`, { x0: 60, y0: (n - 1 - i) * 0.2, x1: 600, y1: (n - 1 - i) * 0.2 + 0.15 }))
    // CPU time used by this process, not time on the clock: on a busy machine the clock runs on while
    // the test waits for a processor, which failed this test at 5.2 s with nothing wrong in the code.
    const started = process.cpuUsage()
    const ordered = companionOrder(lines)
    const used = process.cpuUsage(started)
    const elapsed = (used.user + used.system) / 1000
    expect(ordered.map((l) => l.text)).toEqual(Array.from({ length: n }, (_, i) => `Row ${String(i)}`))
    // The cubic version took about a minute here; the limit leaves room for a slow CI machine.
    expect(elapsed).toBeLessThan(5000)
  })

  it('leaves out artifacts such as page numbers', () => {
    expect(companionOrder([line(0, '7', { x0: 900, y0: 500, x1: 920, y1: 520 }, { artifact: true, readPosition: null })])).toEqual([])
  })
})

describe('companion slide', () => {
  const facts: SlideFacts = {
    pageNumber: 3,
    width: 960,
    height: 540,
    tagged: false,
    lines: [
      line(0, 'Where the water goes', { x0: 60, y0: 54, x1: 500, y1: 98 }, { size: 40 }),
      line(1, '- Oceans', { x0: 60, y0: 420, x1: 300, y1: 450 }),
      line(2, '• Ice', { x0: 60, y0: 460, x1: 300, y1: 490 }),
    ],
    images: [
      { box: { x0: 60, y0: 130, x1: 510, y1: 400 }, status: 'undescribed', alt: null, emptyAlt: false, inTag: false },
      { box: { x0: 600, y0: 130, x1: 700, y1: 200 }, status: 'decorative', alt: null, emptyAlt: false, inTag: false },
    ],
  }

  it('uses the largest text as the title, strips bullet marks and places pictures by position', () => {
    const slide = companionSlide(facts)
    expect(slide.title).toBe('Where the water goes')
    expect(slide.blocks).toEqual([
      { kind: 'image', alt: null },
      { kind: 'line', text: 'Oceans', bullet: true },
      { kind: 'line', text: 'Ice', bullet: true },
    ])
    expect(slide.reordered).toBe(false)
  })

  it('joins a word split by a hyphen at the end of a line, and keeps hyphens that are not at a line break', () => {
    const box = (y: number): Rect => ({ x0: 60, y0: y, x1: 600, y1: y + 30 })
    const slide = companionSlide({
      ...facts,
      images: [],
      lines: [
        line(0, 'Title', { x0: 60, y0: 20, x1: 300, y1: 60 }, { size: 40 }),
        line(1, 'Water returns to the sea by evapo-', box(100)),
        line(2, 'ration and run-off.', box(140)),
        line(3, 'Clouds form over the Pacific-', box(200)),
        line(4, 'Ocean in the north-', box(240)),
        line(5, '- Rain', box(280)),
      ],
    })
    expect(slide.blocks).toEqual([
      { kind: 'line', text: 'Water returns to the sea by evaporation and run-off.', bullet: false },
      // A capital after the hyphen is a name, not the rest of a split word; a bullet starts a new item.
      { kind: 'line', text: 'Clouds form over the Pacific-', bullet: false },
      { kind: 'line', text: 'Ocean in the north-', bullet: false },
      { kind: 'line', text: 'Rain', bullet: true },
    ])
  })
})

describe('joining split words around pictures', () => {
  const box = (y: number): Rect => ({ x0: 60, y0: y, x1: 600, y1: y + 30 })
  const lines = [line(0, 'Title', { x0: 60, y0: 20, x1: 300, y1: 60 }, { size: 40 }), line(1, 'Water returns to the sea by evapo-', box(100)), line(2, 'ration and run-off.', box(160))]
  const picture = (status: 'undescribed' | 'decorative') => ({ box: { x0: 60, y0: 135, x1: 600, y1: 155 }, status, alt: null, emptyAlt: false, inTag: true })
  const base: SlideFacts = { pageNumber: 1, width: 960, height: 540, tagged: true, lines, images: [] }

  it('does not join a word across a picture that starts between its two lines', () => {
    const slide = companionSlide({ ...base, images: [picture('undescribed')] })
    expect(slide.blocks).toEqual([
      { kind: 'line', text: 'Water returns to the sea by evapo-', bullet: false },
      { kind: 'image', alt: null },
      { kind: 'line', text: 'ration and run-off.', bullet: false },
    ])
  })

  it('still joins the word across a decorative picture, which the text version leaves out', () => {
    const slide = companionSlide({ ...base, images: [picture('decorative')] })
    expect(slide.blocks).toEqual([{ kind: 'line', text: 'Water returns to the sea by evaporation and run-off.', bullet: false }])
  })
})

describe('companion documents for the sample decks', () => {
  let problems: Companion
  let accessible: Companion
  beforeAll(async () => {
    const p = await analyseFile(samplePath('water-cycle-with-problems.pdf'))
    problems = buildCompanion(p.deck, p.slides, 'water-cycle-with-problems.pdf')
    const a = await analyseFile(samplePath('water-cycle-accessible.pdf'))
    accessible = buildCompanion(a.deck, a.slides, 'water-cycle-accessible.pdf')
  })

  it('names the deck from its title, or from the file name when it has none', () => {
    expect(accessible.title).toBe('The Water Cycle (accessible sample deck)')
    expect(accessible.language).toBe('en-US')
    expect(problems.title).toBe('water-cycle-with-problems')
    // A file that does not say its language is not claimed to be English: "und" (undetermined)
    // lets a screen reader use the reader's own voice instead of an English one for, say, French slides.
    expect(problems.language).toBe('und')
    expect(companionHtml(problems, 'water-cycle-with-problems.pdf')).toContain('<html lang="und">')
  })

  it('fixes the scrambled slide and says so', () => {
    const text = companionText(problems, 'water-cycle-with-problems.pdf')
    expect(text).toContain('Slide 2: Three stages\n\n(Reading order fixed for this slide: lines above come before lines below them.)\n- Evaporation: the sun warms water into vapour\n')
    expect(text).toContain('Slide 4\n\nThis slide has no text a screen reader can read.\nPicture: Picture with no text alternative in the file.\n')
  })

  it('carries alt text into the HTML version and leaves decoration out', () => {
    const html = companionHtml(accessible, 'water-cycle-accessible.pdf')
    expect(html).toContain('<html lang="en-US">')
    expect(html).toContain('<h2>Slide 3: <span dir="auto">Where the water goes</span></h2>')
    expect(html).toContain('<p><strong>Picture:</strong> <span dir="auto">Bar chart: oceans hold 97 percent of Earth&#39;s water, ice and snow 2 percent, everything else 1 percent.</span></p>')
    expect(html).toContain('<ul>\n<li dir="auto">Evaporation: the sun warms water into vapour</li>')
    expect(html.match(/<strong>Picture:/g)).toHaveLength(1)
    expect(html).not.toContain('Reading order fixed')
  })

  it('lets each heading, paragraph and list item take its own direction, so right-to-left text is not mangled', () => {
    const mixed: Companion = { title: 'دورة الماء', language: 'ar', slides: [{ number: 1, title: 'دورة الماء', blocks: [{ kind: 'line', text: 'التبخر', bullet: true }, { kind: 'line', text: 'Evaporation (English)', bullet: false }], reordered: false }] }
    const html = companionHtml(mixed, 'deck.pdf')
    expect(html).toContain('<h1 dir="auto">دورة الماء (text version)</h1>')
    // The English label before the slide title would set the direction of the whole heading, so the
    // title from the PDF takes its own direction in an element of its own.
    expect(html).toContain('<h2>Slide 1: <span dir="auto">دورة الماء</span></h2>')
    expect(html).toContain('<li dir="auto">التبخر</li>')
    expect(html).toContain('<p dir="auto">Evaporation (English)</p>')
    expect(companionText(mixed, 'deck.pdf')).toContain('Slide 1: دورة الماء\n\n- التبخر\nEvaporation (English)\n')
  })

  it('gives a picture description and a quoted line their own direction, apart from the English label before them', () => {
    // dir="auto" takes the first strong character, which would be the P of the label, so an Arabic
    // description ending in punctuation would be laid out left to right.
    const rtl: Companion = { title: 'T', language: 'ar', slides: [{ number: 1, title: null, blocks: [{ kind: 'image', alt: 'رسم بياني للماء.' }], reordered: false }] }
    const finding: Finding = { check: 'small-text', box: null, text: 'التبخر.', measured: '12 pt', mark: '12 pt', detail: 'Small.', fix: 'Larger.', estimate: false }
    const html = companionHtml(rtl, 'deck.pdf', { deck: [], slides: [{ number: 1, findings: [finding] }] })
    expect(html).toContain('<p><strong>Picture:</strong> <span dir="auto">رسم بياني للماء.</span></p>')
    expect(html).toContain('<p><strong>Text too small</strong>: <span dir="auto">&quot;التبخر.&quot;</span></p>')
  })

  it('escapes text from the PDF in the HTML version', () => {
    const hostile: Companion = { title: '<script>x</script>', language: 'en" onload="x', slides: [{ number: 1, title: 'a & b', blocks: [{ kind: 'line', text: '<img src=x>', bullet: false }], reordered: false }] }
    const html = companionHtml(hostile, 'a<b>.pdf')
    expect(html).not.toMatch(/<script>|<img|<b>|" onload/)
    expect(html).toContain('&lt;img src=x&gt;')
  })
})

describe('the author section of the text version', () => {
  const companion: Companion = { title: 'Deck', language: 'en', slides: [{ number: 1, title: 'Title', blocks: [], reordered: false }] }
  const finding: Finding = { check: 'low-contrast', box: null, text: 'Pale <words>', measured: '2.84:1, text #999999 on #ffffff; normal text needs 4.5:1', mark: '2.84:1', detail: 'Estimated.', fix: 'Make the text darker or the background lighter until the ratio is at least 4.5:1.', estimate: true }
  const fixes: AuthorFixes = { deck: [{ name: 'No tags', detail: 'Export with tags.' }], slides: [{ number: 1, findings: [] }, { number: 2, findings: [finding] }] }

  it('lists every finding with its measured value and how to fix it, after the slides, in the HTML version', () => {
    const html = companionHtml(companion, 'deck.pdf', fixes)
    expect(html.indexOf('For the author: barriers found and how to fix them')).toBeGreaterThan(html.indexOf('Slide 1: Title'))
    expect(html).toContain('<h3>The deck as a whole</h3>\n<ul>\n<li><strong>No tags:</strong> Export with tags.</li>\n</ul>')
    expect(html).toContain('<h3>Slide 2</h3>')
    expect(html).not.toContain('<h3>Slide 1</h3>')
    // Contrast is an estimate on the page, and stays labelled as one in the download.
    expect(html).toContain('<strong>Low contrast</strong> (estimate): <span dir="auto">&quot;Pale &lt;words&gt;&quot;</span>')
    expect(html).toContain('<p><strong>How to fix it:</strong> Make the text darker or the background lighter until the ratio is at least 4.5:1.</p>')
  })

  it('carries the same advice in the plain text version', () => {
    const text = companionText(companion, 'deck.pdf', fixes)
    expect(text).toContain('For the author: barriers found and how to fix them\n\nThe deck as a whole\n- No tags: Export with tags.\n\nSlide 2\n1. Low contrast (estimate): "Pale <words>"\n   Measured: 2.84:1, text #999999 on #ffffff; normal text needs 4.5:1\n   How to fix it: Make the text darker or the background lighter until the ratio is at least 4.5:1.\n')
  })

  it('says so when nothing was found, and leaves the section out when no results are given', () => {
    expect(companionText(companion, 'deck.pdf', { deck: [], slides: [{ number: 1, findings: [] }] })).toContain('For the author: barriers found and how to fix them\n\nThese checks found no barriers in this deck.\n')
    expect(companionText(companion, 'deck.pdf')).not.toContain('For the author')
  })
})

describe('the file name of the text version download', () => {
  it('keeps the deck name, with each run of spaces and punctuation as one hyphen', () => {
    expect(downloadBase('water-cycle-with-problems.pdf')).toBe('water-cycle-with-problems')
    expect(downloadBase('Week 3: Earth Science (v2).PDF')).toBe('Week-3-Earth-Science-v2')
  })

  it('keeps letters and digits of any script, so a deck named in Spanish, Chinese or Arabic keeps its name', () => {
    expect(downloadBase('Física 1.pdf')).toBe('Física-1')
    // As macOS can give it: the accent a separate combining mark after the letter.
    expect(downloadBase('Fi\u0301sica.pdf')).toBe('Fi\u0301sica')
    expect(downloadBase('第三周 水循环.pdf')).toBe('第三周-水循环')
    expect(downloadBase('الدورة المائية.pdf')).toBe('الدورة-المائية')
  })

  it('never starts or ends with a hyphen or a dot, and falls back to "slides" when nothing is left', () => {
    expect(downloadBase('(draft) slides.pdf')).toBe('draft-slides')
    expect(downloadBase('.hidden.pdf')).toBe('hidden')
    expect(downloadBase('???.pdf')).toBe('slides')
    expect(downloadBase('.pdf')).toBe('slides')
  })
})

describe('the language of the text version', () => {
  const deck = (language: string | null): DeckFacts => ({ pageCount: 1, title: 'Deck', language, marked: true })

  it('writes the language the file declares as a standard language tag, which is what a screen reader reads to pick its voice', () => {
    expect(buildCompanion(deck('en-US'), [], 'd.pdf').language).toBe('en-US')
    expect(buildCompanion(deck('fr'), [], 'd.pdf').language).toBe('fr')
    expect(buildCompanion(deck('EN-gb'), [], 'd.pdf').language).toBe('en-GB')
    // The underscore form some software uses for locales is not a language tag; its hyphen form is.
    expect(buildCompanion(deck('pt_BR'), [], 'd.pdf').language).toBe('pt-BR')
  })

  it('writes "und" for a value that is not a language tag, rather than a lang attribute a screen reader cannot use', () => {
    expect(buildCompanion(deck('English'), [], 'd.pdf').language).toBe('und')
    expect(buildCompanion(deck('en US'), [], 'd.pdf').language).toBe('und')
    expect(buildCompanion(deck('x-default'), [], 'd.pdf').language).toBe('und')
    expect(buildCompanion(deck(null), [], 'd.pdf').language).toBe('und')
  })
})
