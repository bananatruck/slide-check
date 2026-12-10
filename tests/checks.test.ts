import { describe, expect, it } from 'vitest'
import { checkSlide, equivalentSize, fmt, isAboveInColumn, isLargeText, minSizeSetting, readLate, DEFAULT_SETTINGS } from '../src/checks.ts'
import { contrastRatio, type ColourSample, type Rect, type Rgb } from '../src/contrast.ts'
import type { SlideFacts, SlideImage, TextLine } from '../src/extract.ts'

function line(streamIndex: number, text: string, box: Rect, extra: Partial<TextLine> = {}): TextLine {
  return { streamIndex, text, box, size: 24, bold: false, fontName: 'Helvetica', artifact: false, readPosition: streamIndex, ...extra }
}

function slide(lines: TextLine[], images: SlideImage[] = [], extra: Partial<SlideFacts> = {}): SlideFacts {
  return { pageNumber: 1, width: 960, height: 540, tagged: false, lines, images, ...extra }
}

function measured(text: Rgb, background: Rgb, busyBackground = false): ColourSample {
  return { kind: 'measured', text, background, ratio: contrastRatio(text, background), backgroundShare: busyBackground ? 0.3 : 0.8, busyBackground }
}

const none = new Map<number, ColourSample>()

describe('size rules', () => {
  it('formats sizes with at most one decimal', () => {
    expect([fmt(12.0035), fmt(17.65), fmt(18)]).toEqual(['12', '17.7', '18'])
  })

  it('notes text that a tagged PDF leaves outside its tags', () => {
    const report = checkSlide(slide([line(0, 'Loose', { x0: 0, y0: 0, x1: 10, y1: 10 }, { readPosition: null })], [], { tagged: true }), none, DEFAULT_SETTINGS)
    expect(report.notes).toContain('1 line of text is outside the tags and not marked as decoration, so a screen reader may skip it.')
  })

  it('scales sizes to a 7.5 inch tall slide by the short side of the page', () => {
    expect(equivalentSize(18, { width: 960, height: 540 })).toBe(18)
    expect(equivalentSize(18, { width: 720, height: 540 })).toBe(18)
    expect(equivalentSize(20, { width: 1920, height: 1080 })).toBe(10)
  })

  it('judges a portrait page as a printed handout at its real size, not as a slide', () => {
    // A portrait US Letter page used to be scaled by its width as if projected, so 20 pt body text
    // counted as 17.65 pt and was flagged. A handout is read in the hand, at its real size.
    expect(equivalentSize(20, { width: 612, height: 792 })).toBe(20)
    const page = { width: 612, height: 792 }
    const body = checkSlide(slide([line(0, 'Body', { x0: 60, y0: 200, x1: 300, y1: 214 }, { size: 12 })], [], page), none, DEFAULT_SETTINGS)
    expect(body.findings).toHaveLength(0)
    expect(body.notes).toContain('This page is portrait, so it is judged as a printed handout: text at its real size, with a minimum of 12 pt instead of the slide minimum.')
    const footnote = checkSlide(slide([line(0, 'Footnote', { x0: 60, y0: 700, x1: 300, y1: 709 }, { size: 9 })], [], page), none, DEFAULT_SETTINGS).findings[0]
    expect(footnote?.measured).toBe('9 pt on a portrait page, judged as a printed handout; the minimum for handouts is 12 pt')
    expect(footnote?.fix).toMatch(/^Make this text at least 12 pt\. Clear print guidance for printed documents asks for at least 12 pt/)
  })

  it('follows the WCAG large text thresholds', () => {
    expect(isLargeText(18, false)).toBe(true)
    expect(isLargeText(17.9, false)).toBe(false)
    expect(isLargeText(14, true)).toBe(true)
    expect(isLargeText(13.9, true)).toBe(false)
  })

  it('flags text below the minimum and reports the measured size', () => {
    const report = checkSlide(slide([line(0, 'Footnote', { x0: 60, y0: 480, x1: 300, y1: 492 }, { size: 11 }), line(1, 'Body', { x0: 60, y0: 200, x1: 300, y1: 230 })]), none, DEFAULT_SETTINGS)
    const small = report.findings.filter((f) => f.check === 'small-text')
    expect(small).toHaveLength(1)
    expect(small[0]?.text).toBe('Footnote')
    expect(small[0]?.measured).toBe('11 pt; the minimum set is 18 pt')
    expect(small[0]?.estimate).toBe(false)
  })

  it('states the scaled size on a page that is not 7.5 inches tall', () => {
    const report = checkSlide(slide([line(0, 'Tiny', { x0: 0, y0: 0, x1: 10, y1: 10 }, { size: 24 })], [], { width: 1920, height: 1080 }), none, DEFAULT_SETTINGS)
    expect(report.findings[0]?.measured).toBe('24 pt on this page size, like 12 pt on a 7.5 inch tall slide; the minimum set is 18 pt')
  })

  it('does not judge the size of text that is not painted: zero size, or no ink in the rendered slide', () => {
    const hidden = line(0, 'ocr layer words', { x0: 60, y0: 100, x1: 300, y1: 106 }, { size: 6 })
    const zero = line(1, 'zero size', { x0: 60, y0: 200, x1: 60, y1: 200 }, { size: 0 })
    const report = checkSlide(slide([hidden, zero]), new Map<number, ColourSample>([[0, { kind: 'no-ink', background: [255, 255, 255] }]]), DEFAULT_SETTINGS)
    expect(report.findings).toEqual([])
    expect(report.notes).toContain('2 lines of text are in the file but not visible on the slide (zero size, or no ink in the rendered pixels, as in the hidden text layer of scanned slides), so their size and contrast were not judged.')
  })

  it('uses the minimum size from the settings', () => {
    const facts = slide([line(0, 'Body', { x0: 0, y0: 0, x1: 10, y1: 10 }, { size: 20 })])
    expect(checkSlide(facts, none, { minSize: 18 }).findings).toHaveLength(0)
    expect(checkSlide(facts, none, { minSize: 24 }).findings).toHaveLength(1)
  })
})

describe('the smallest size setting', () => {
  it('uses a size within the allowed range as typed, and brings one outside it to the nearer end', () => {
    expect(minSizeSetting('24', 8, 60)).toBe(24)
    expect(minSizeSetting('20.5', 8, 60)).toBe(20.5)
    expect(minSizeSetting('2', 8, 60)).toBe(8)
    expect(minSizeSetting('0', 8, 60)).toBe(8)
    expect(minSizeSetting('400', 8, 60)).toBe(60)
  })

  it('falls back to the default when nothing usable was typed', () => {
    expect(minSizeSetting('', 8, 60)).toBe(DEFAULT_SETTINGS.minSize)
    expect(minSizeSetting('  ', 8, 60)).toBe(DEFAULT_SETTINGS.minSize)
    expect(minSizeSetting('abc', 8, 60)).toBe(DEFAULT_SETTINGS.minSize)
  })
})

describe('contrast check', () => {
  const box = { x0: 60, y0: 100, x1: 400, y1: 130 }

  it('needs 4.5:1 for normal text and 3:1 for large text', () => {
    const grey: Rgb = [0x88, 0x88, 0x88] // 3.54:1 on white
    const big = checkSlide(slide([line(0, 'Big', box, { size: 24 })]), new Map([[0, measured(grey, [255, 255, 255])]]), DEFAULT_SETTINGS)
    expect(big.findings).toHaveLength(0)
    const small = checkSlide(slide([line(0, 'Small', box, { size: 16 })]), new Map([[0, measured(grey, [255, 255, 255])]]), { minSize: 12 })
    expect(small.findings).toHaveLength(1)
    expect(small.findings[0]?.measured).toBe('3.54:1, text #888888 on #ffffff; normal text needs 4.5:1')
    expect(small.findings[0]?.estimate).toBe(true)
  })

  it('never shows a failing ratio rounded up to the threshold it fails', () => {
    const sample: ColourSample = { kind: 'measured', text: [0x77, 0x77, 0x77], background: [255, 255, 255], ratio: 4.497, backgroundShare: 0.8, busyBackground: false }
    const report = checkSlide(slide([line(0, 'Almost', box, { size: 16 })]), new Map([[0, sample]]), { minSize: 12 })
    expect(report.findings[0]?.measured).toBe('4.49:1, text #777777 on #ffffff; normal text needs 4.5:1')
    const large: ColourSample = { ...sample, ratio: 2.9999 }
    expect(checkSlide(slide([line(0, 'Big', box)]), new Map([[0, large]]), DEFAULT_SETTINGS).findings[0]?.measured).toMatch(/^2\.99:1/)
  })

  it('treats 14 pt bold as large', () => {
    const grey: Rgb = [0x88, 0x88, 0x88]
    const report = checkSlide(slide([line(0, 'Bold', box, { size: 14, bold: true })]), new Map([[0, measured(grey, [255, 255, 255])]]), { minSize: 12 })
    expect(report.findings).toHaveLength(0)
  })

  it('says when a background is busy and when nothing could be measured', () => {
    const report = checkSlide(
      slide([line(0, 'Over photo', box), line(1, 'Hidden', { ...box, y0: 200, y1: 230 })]),
      new Map<number, ColourSample>([[0, measured([200, 200, 200], [255, 255, 255], true)], [1, { kind: 'no-ink', background: [255, 255, 255] }]]),
      DEFAULT_SETTINGS,
    )
    expect(report.findings[0]?.detail).toMatch(/picture, a gradient or more than one colour/)
    // The ratio moves along a line on a busy background, so it is not given to two decimals.
    expect(report.findings[0]?.measured).toBe('about 1.6:1 where the line has the least contrast, text #c8c8c8 on #ffffff; large text needs 3:1')
    expect(report.notes.some((n) => n.startsWith('1 line of text is in the file but not visible on the slide'))).toBe(true)
    expect(report.notes.some((n) => n.startsWith('1 line sits on a picture, a gradient or more than one colour'))).toBe(true)
  })
})

describe('reading order rule', () => {
  const title = { x0: 60, y0: 54, x1: 300, y1: 98 }
  const bullet = (i: number): Rect => ({ x0: 60, y0: 150 + i * 50, x1: 600, y1: 180 + i * 50 })

  it('recognises a line above another in the same column', () => {
    expect(isAboveInColumn(title, bullet(0))).toBe(true)
    expect(isAboveInColumn(bullet(0), title)).toBe(false)
    expect(isAboveInColumn(title, { x0: 500, y0: 150, x1: 700, y1: 180 })).toBe(false)
  })

  it('flags a title read after the lines below it', () => {
    const lines = [line(0, 'One', bullet(0)), line(1, 'Two', bullet(1)), line(2, 'Title', title)]
    const late = readLate(lines)
    expect(late.map((l) => l.line.text)).toEqual(['Title'])
    expect(late[0]?.before.map((l) => l.text)).toEqual(['One', 'Two'])
    const report = checkSlide(slide(lines), none, DEFAULT_SETTINGS)
    expect(report.findings.find((f) => f.check === 'reading-order')?.measured).toBe('Read 3rd of 3, after 2 lines below it in the same column')
    expect(report.findings.find((f) => f.check === 'reading-order')?.detail).toMatch(/^A screen reader follows the order the text is written in the file \(this page has no tags\)\./)
    expect(report.notes).toContain('A screen reader gets this slide\'s text in this order: 1. "One" 2. "Two" 3. "Title"')
  })

  it('does not flag two columns read one after the other', () => {
    const lines = [
      line(0, 'Title', { x0: 60, y0: 54, x1: 900, y1: 98 }),
      line(1, 'Left head', { x0: 60, y0: 160, x1: 260, y1: 196 }),
      line(2, 'Left body', { x0: 60, y0: 218, x1: 400, y1: 245 }),
      line(3, 'Right head', { x0: 520, y0: 160, x1: 720, y1: 196 }),
      line(4, 'Right body', { x0: 520, y0: 218, x1: 860, y1: 245 }),
    ]
    expect(readLate(lines)).toEqual([])
  })

  it('ignores lines a screen reader does not read, and lines on one baseline', () => {
    const lines = [line(0, 'Body', bullet(0)), line(1, 'Page 3', title, { readPosition: null, artifact: true }), line(2, 'Same row', { ...bullet(0), x0: 300 })]
    expect(readLate(lines)).toEqual([])
  })
})

describe('image and picture checks', () => {
  const picture: SlideImage = { box: { x0: 40, y0: 180, x1: 920, y1: 356 }, status: 'undescribed', alt: null, emptyAlt: false, inTag: true }

  it('explains why an image has no text alternative', () => {
    // Tags are read per page, and a deck can have tags on some pages only, so the wording is about the page.
    expect(checkSlide(slide([], [picture]), none, DEFAULT_SETTINGS).findings[0]?.measured).toBe('This page has no structure tags, so no image on it can carry a text alternative')
    expect(checkSlide(slide([], [{ ...picture, emptyAlt: true }], { tagged: true }), none, DEFAULT_SETTINGS).findings[0]?.measured).toMatch(/empty \/Alt/)
    expect(checkSlide(slide([], [picture], { tagged: true }), none, DEFAULT_SETTINGS).findings[0]?.measured).toBe('This image is inside a tag with no /Alt text')
    expect(checkSlide(slide([], [{ ...picture, inTag: false }], { tagged: true }), none, DEFAULT_SETTINGS).findings[0]?.measured).toMatch(/^This image is outside the tags/)
  })

  it('reports a slide whose only content is pictures', () => {
    const report = checkSlide(slide([], [picture]), none, DEFAULT_SETTINGS)
    const finding = report.findings.find((f) => f.check === 'text-in-picture')
    expect(finding?.measured).toBe('No text layer on this slide; 1 picture, the largest covering 30% of the slide')
  })

  it('says a slide whose only text is marked as decoration has no readable text, not no text layer', () => {
    const pageNumber = line(0, '7', { x0: 900, y0: 500, x1: 920, y1: 520 }, { artifact: true, readPosition: null })
    const finding = checkSlide(slide([pageNumber], [picture]), none, DEFAULT_SETTINGS).findings.find((f) => f.check === 'text-in-picture')
    expect(finding?.measured).toBe('No readable text on this slide: its only line of text is marked as decoration; 1 picture, the largest covering 30% of the slide')
  })

  it('does not report decoration, and lists alt text for a person to judge', () => {
    const report = checkSlide(
      slide([line(0, 'Hi', { x0: 0, y0: 0, x1: 10, y1: 10 })], [{ ...picture, status: 'decorative' }, { ...picture, status: 'described', alt: 'A chart' }]),
      none,
      DEFAULT_SETTINGS,
    )
    expect(report.findings.filter((f) => f.check !== 'low-contrast')).toEqual([])
    expect(report.notes).toContain('An image has this alt text, which only a person can judge: "A chart"')
    expect(report.notes).toContain('1 image is marked as decoration by the file, so a screen reader skips it.')
  })

  it('does not call a slide of decoration only a picture of text', () => {
    expect(checkSlide(slide([], [{ ...picture, status: 'decorative' }]), none, DEFAULT_SETTINGS).findings).toEqual([])
  })
})

describe('the value drawn beside each box on the slide', () => {
  const box = { x0: 60, y0: 200, x1: 300, y1: 230 }
  const picture: SlideImage = { box: { x0: 40, y0: 180, x1: 920, y1: 356 }, status: 'undescribed', alt: null, emptyAlt: false, inTag: true }

  it('is the measured value in a few words, the same number the finding states', () => {
    const small = checkSlide(slide([line(0, 'Footnote', box, { size: 11 })]), none, DEFAULT_SETTINGS).findings[0]
    expect(small?.mark).toBe('11 pt')
    expect(small?.measured.startsWith(small.mark)).toBe(true)
    const pale = checkSlide(slide([line(0, 'Pale', box, { size: 16 })]), new Map([[0, measured([0x99, 0x99, 0x99], [255, 255, 255])]]), { minSize: 12 }).findings[0]
    expect(pale?.mark).toBe('2.84:1')
    const busy = checkSlide(slide([line(0, 'Pale', box, { size: 16 })]), new Map([[0, measured([0x99, 0x99, 0x99], [255, 255, 255], true)]]), { minSize: 12 }).findings[0]
    expect(busy?.mark).toBe('about 2.8:1')
    const late = checkSlide(slide([line(1, 'Body', { x0: 60, y0: 300, x1: 300, y1: 330 }), line(0, 'Title', { x0: 60, y0: 60, x1: 300, y1: 90 }, { readPosition: 1 })].map((l, i) => ({ ...l, readPosition: i }))), none, DEFAULT_SETTINGS).findings.find((f) => f.check === 'reading-order')
    expect(late?.mark).toBe('Read 2nd of 2')
    const pictures = checkSlide(slide([], [picture]), none, DEFAULT_SETTINGS).findings
    expect(pictures.map((f) => f.mark)).toEqual(['No alt text', 'No text layer'])
  })
})

describe('how to fix each kind of finding', () => {
  const box = { x0: 60, y0: 200, x1: 300, y1: 230 }

  it('gives the minimum size, on this page size too, and where the minimum comes from', () => {
    const standard = checkSlide(slide([line(0, 'Footnote', box, { size: 11 })]), none, DEFAULT_SETTINGS).findings[0]
    expect(standard?.fix).toBe('Make this text at least 18 pt. That is the minimum set under Settings (18 pt by default, a common rule of thumb for text projected in a room); or move the text to the speaker notes or a handout.')
    const wide = checkSlide(slide([line(0, 'Tiny', box, { size: 24 })], [], { width: 1920, height: 1080 }), none, DEFAULT_SETTINGS).findings[0]
    expect(wide?.fix).toMatch(/^Make this text at least 36 pt on this page size \(18 pt on a 7\.5 inch tall slide\)\./)
  })

  it('gives the measured ratio, the minimum, and which way to change the colours', () => {
    const dark = checkSlide(slide([line(0, 'Pale', box, { size: 16 })]), new Map([[0, measured([0x99, 0x99, 0x99], [255, 255, 255])]]), { minSize: 12 }).findings[0]
    expect(dark?.fix).toBe('This text measures 2.84:1 and needs at least 4.5:1. Make the text darker or the background lighter until the ratio is at least 4.5:1, and check again. Text of 18 pt or more, or 14 pt bold, needs only 3:1.')
    const light = checkSlide(slide([line(0, 'Pale on dark', box, { size: 30 })]), new Map([[0, measured([0x66, 0x66, 0x66], [0x22, 0x22, 0x22])]]), DEFAULT_SETTINGS).findings[0]
    expect(light?.fix).toBe('This text measures 2.77:1 and needs at least 3:1. Make the text lighter or the background darker until the ratio is at least 3:1, and check again.')
  })

  it('gives the large text sizes in the units of the page being checked', () => {
    // On a 1920 by 1080 point page, 18 pt counts as 9 pt on a standard slide, so large text there is
    // 36 pt, or 28 pt bold. A portrait handout is read at its real size, so 18 pt and 14 pt stay.
    const pale = new Map([[0, measured([0x99, 0x99, 0x99], [255, 255, 255])]])
    const wide = checkSlide(slide([line(0, 'Pale', box, { size: 30 })], [], { width: 1920, height: 1080 }), pale, { minSize: 12 }).findings.find((f) => f.check === 'low-contrast')
    expect(wide?.measured).toMatch(/normal text needs 4\.5:1$/)
    expect(wide?.fix).toMatch(/ Text of 36 pt or more on this page size, or 28 pt bold \(18 pt or 14 pt bold on a 7\.5 inch tall slide\), needs only 3:1\.$/)
    const handout = checkSlide(slide([line(0, 'Pale', box, { size: 16 })], [], { width: 612, height: 792 }), pale, DEFAULT_SETTINGS).findings.find((f) => f.check === 'low-contrast')
    expect(handout?.fix).toMatch(/ Text of 18 pt or more, or 14 pt bold, needs only 3:1\.$/)
  })

  it('says how to add alt text and that the PDF must keep its tags', () => {
    const picture: SlideImage = { box, status: 'undescribed', alt: null, emptyAlt: false, inTag: false }
    const fix = checkSlide(slide([], [picture]), none, DEFAULT_SETTINGS).findings.find((f) => f.check === 'image-no-alt')?.fix ?? ''
    expect(fix).toMatch(/right-click the picture/)
    expect(fix).toMatch(/decorative/)
    expect(fix).toMatch(/exported with tags/)
  })

  it('names the line to move for reading order, and says to retype words that are only a picture', () => {
    const lines = [line(0, 'Point one', { x0: 60, y0: 150, x1: 600, y1: 180 }), line(1, 'Title', { x0: 60, y0: 54, x1: 300, y1: 98 }, { size: 40 })]
    const order = checkSlide(slide(lines), none, DEFAULT_SETTINGS).findings.find((f) => f.check === 'reading-order')
    expect(order?.fix).toMatch(/^Move "Title" before "Point one" in the slide's reading order/)
    const picture: SlideImage = { box, status: 'described', alt: 'x', emptyAlt: false, inTag: true }
    const words = checkSlide(slide([], [picture]), none, DEFAULT_SETTINGS).findings.find((f) => f.check === 'text-in-picture')
    expect(words?.fix).toMatch(/^Type the words as real text/)
  })

  it('gives every finding advice that is not empty', () => {
    const report = checkSlide(slide([line(0, 'Small', box, { size: 8 })]), new Map([[0, measured([200, 200, 200], [255, 255, 255])]]), DEFAULT_SETTINGS)
    for (const f of report.findings) expect(f.fix.length).toBeGreaterThan(20)
  })
})
