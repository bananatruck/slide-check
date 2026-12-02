import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { checkSlide, DEFAULT_SETTINGS, type SlideReport } from '../src/checks.ts'
import type { DeckFacts } from '../src/extract.ts'
import { analyseFile, samplePath } from './helpers/node-pdf.ts'

// Contrast needs rendered pixels and is covered by the browser test; here no colours are passed in.
const noPixels = new Map()

async function check(name: string): Promise<{ deck: DeckFacts; reports: SlideReport[] }> {
  const { deck, slides } = await analyseFile(samplePath(name))
  return { deck, reports: slides.map((s) => checkSlide(s, noPixels, DEFAULT_SETTINGS)) }
}

function summary(reports: SlideReport[]): string[][] {
  return reports.map((r) => r.findings.map((f) => `${f.check}${f.text === null ? '' : `: ${f.text}`}`))
}

describe('the accessible sample deck', () => {
  let result: Awaited<ReturnType<typeof check>>
  beforeAll(async () => {
    result = await check('water-cycle-accessible.pdf')
  })

  it('declares a title, a language and tags', () => {
    expect(result.deck).toEqual({ pageCount: 5, title: 'The Water Cycle (accessible sample deck)', language: 'en-US', marked: true })
    expect(result.reports.every((r) => r.facts.tagged)).toBe(true)
  })

  it('has no findings from the checks that need no pixels', () => {
    expect(summary(result.reports)).toEqual([[], [], [], [], []])
  })

  it('reads the chart alt text and the decorative wave from the tags', () => {
    expect(result.reports[0]?.facts.images.map((i) => i.status)).toEqual(['decorative'])
    expect(result.reports[2]?.facts.images[0]?.alt).toMatch(/^Bar chart: oceans hold 97 percent/)
  })

  it('reads the two-column slide in tag order, left column first', () => {
    const order = [...(result.reports[4]?.facts.lines ?? [])].sort((a, b) => (a.readPosition ?? 0) - (b.readPosition ?? 0)).map((l) => l.text)
    expect(order).toEqual(['Compare the two', 'Evaporation', 'Liquid water becomes vapour.', 'It needs heat.', 'Condensation', 'Vapour becomes droplets.', 'It gives heat off.'])
  })

  it('measures sizes and weights from the text layer', () => {
    const first = result.reports[0]?.facts.lines ?? []
    expect(first.map((l) => [l.text, l.size, l.bold])).toEqual([
      ['The Water Cycle', 54, true],
      ['Week 3 - Earth Science 101', 28, false],
      ['Accessible sample deck, made up for Slide Check', 18, false],
    ])
  })
})

describe('the sample deck with problems', () => {
  let result: Awaited<ReturnType<typeof check>>
  beforeAll(async () => {
    result = await check('water-cycle-with-problems.pdf')
  })

  it('has no title, no language and no tags', () => {
    expect(result.deck).toEqual({ pageCount: 5, title: null, language: null, marked: false })
    expect(result.reports.some((r) => r.facts.tagged)).toBe(false)
  })

  it('finds every planted problem that needs no pixels, on the right slide', () => {
    expect(summary(result.reports)).toEqual([
      ['small-text: Sample deck with planted problems, made up for Slide Check'],
      ['small-text: Numbers on the next slide are made up for this sample.', 'reading-order: Three stages'],
      ['image-no-alt'],
      ['image-no-alt', 'text-in-picture'],
      [],
    ])
  })

  it('states the measured values', () => {
    const second = result.reports[1]?.findings ?? []
    expect(second.map((f) => f.measured)).toEqual(['11 pt; the minimum set is 18 pt', 'Read 5th of 5, after 4 lines below it in the same column'])
    expect(result.reports[3]?.findings[1]?.measured).toBe('No text layer on this slide; 1 picture, the largest covering 30% of the slide')
  })
})

describe('a PDF printed by Chromium (made-up slides, tagged, embedded subset fonts)', () => {
  let result: Awaited<ReturnType<typeof check>>
  beforeAll(async () => {
    const { deck, slides } = await analyseFile(join(import.meta.dirname, 'fixtures', 'chromium-slides.pdf'))
    result = { deck, reports: slides.map((s) => checkSlide(s, noPixels, DEFAULT_SETTINGS)) }
  })

  it('reads the title, language and tags', () => {
    expect(result.deck).toEqual({ pageCount: 3, title: 'Made-up lesson: fractions', language: 'en', marked: true })
  })

  it('reads subset font names, so bold is detected', () => {
    const first = result.reports[0]?.facts.lines ?? []
    expect(first.map((l) => [l.text, l.bold])).toEqual([
      ['Adding fractions', true],
      ['Find a common denominator first.', false],
      ['Then add the numerators.', false],
      ['Made-up example slide for a test.', false],
    ])
  })

  it('scales sizes on a page that is not 7.5 inches tall', () => {
    expect(result.reports[0]?.findings.map((f) => f.measured)).toEqual(['9 pt on this page size, like 12 pt on a 7.5 inch tall slide; the minimum set is 18 pt'])
  })

  it('reads alt text from a Figure tag, and flags an image left outside the tags', () => {
    expect(result.reports[1]?.facts.images.map((i) => [i.status, i.alt])).toEqual([['described', 'A number line from 0 to 1 marked in quarters']])
    expect(result.reports[1]?.findings).toEqual([])
    expect(result.reports[2]?.findings.map((f) => f.measured)).toEqual(['This image is outside the tags: it has no /Alt text and is not marked as decoration'])
  })
})
