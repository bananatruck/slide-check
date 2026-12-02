// The two synthetic sample decks. Same lesson, one built to be readable and one with planted problems.
// All content is made up for this sample; it is not anyone's real lecture.

import type { Deck, Rgb, Slide } from './pdf-writer.ts'
import { barChart, pictureOfWords, waveStripe } from './raster.ts'

const W = 960
const H = 540
const INK: Rgb = [26, 26, 26]
const MUTED: Rgb = [68, 68, 68]
const NAVY: Rgb = [16, 32, 64]
const WHITE: Rgb = [255, 255, 255]
const SKY: Rgb = [159, 211, 255]
const MIST: Rgb = [232, 238, 245]

const chart = barChart([97, 2, 1], [24, 64, 120])
const CHART_ALT = 'Bar chart: oceans hold 97 percent of Earth\'s water, ice and snow 2 percent, everything else 1 percent.'

function compareSlide(): Slide {
  return {
    items: [
      { kind: 'rect', x: 0, top: 0, w: W, h: H, color: NAVY },
      { kind: 'text', text: 'Compare the two', x: 60, top: 90, size: 40, bold: true, color: WHITE, role: 'H1' },
      { kind: 'text', text: 'Evaporation', x: 60, top: 190, size: 30, bold: true, color: SKY },
      { kind: 'text', text: 'Liquid water becomes vapour.', x: 60, top: 240, size: 24, color: MIST },
      { kind: 'text', text: 'It needs heat.', x: 60, top: 280, size: 24, color: MIST },
      { kind: 'text', text: 'Condensation', x: 520, top: 190, size: 30, bold: true, color: SKY },
      { kind: 'text', text: 'Vapour becomes droplets.', x: 520, top: 240, size: 24, color: MIST },
      { kind: 'text', text: 'It gives heat off.', x: 520, top: 280, size: 24, color: MIST },
    ],
  }
}

export const accessibleDeck: Deck = {
  width: W,
  height: H,
  title: 'The Water Cycle (accessible sample deck)',
  lang: 'en-US',
  tagged: true,
  slides: [
    {
      items: [
        { kind: 'text', text: 'The Water Cycle', x: 60, top: 200, size: 54, bold: true, color: INK, role: 'H1' },
        { kind: 'text', text: 'Week 3 - Earth Science 101', x: 60, top: 260, size: 28, color: INK },
        { kind: 'image', x: 60, top: 300, w: 360, h: 36, raster: waveStripe([24, 64, 120]), decorative: true },
        { kind: 'text', text: 'Accessible sample deck, made up for Slide Check', x: 60, top: 490, size: 18, color: MUTED },
      ],
    },
    {
      items: [
        { kind: 'text', text: 'Three stages', x: 60, top: 90, size: 40, bold: true, color: INK, role: 'H1' },
        { kind: 'text', text: '- Evaporation: the sun warms water into vapour', x: 60, top: 180, size: 26, color: INK },
        { kind: 'text', text: '- Condensation: vapour cools into clouds', x: 60, top: 230, size: 26, color: INK },
        { kind: 'text', text: '- Precipitation: water falls as rain or snow', x: 60, top: 280, size: 26, color: INK },
        { kind: 'text', text: 'Numbers on the next slide are made up for this sample.', x: 60, top: 490, size: 18, color: MUTED },
      ],
    },
    {
      items: [
        { kind: 'text', text: 'Where the water goes', x: 60, top: 90, size: 40, bold: true, color: INK, role: 'H1' },
        { kind: 'image', x: 60, top: 130, w: 450, h: 270, raster: chart, alt: CHART_ALT },
        { kind: 'rect', x: 540, top: 200, w: 380, h: 60, color: [255, 243, 176] },
        { kind: 'text', text: 'Oceans hold almost all of it', x: 556, top: 240, size: 26, color: INK },
      ],
    },
    {
      items: [
        { kind: 'text', text: 'Quiz time', x: 60, top: 200, size: 54, bold: true, color: INK, role: 'H1' },
        { kind: 'text', text: 'What makes clouds?', x: 60, top: 280, size: 36, color: INK },
      ],
    },
    compareSlide(),
  ],
}

export const problemDeck: Deck = {
  width: W,
  height: H,
  tagged: false,
  slides: [
    {
      items: [
        { kind: 'text', text: 'The Water Cycle', x: 60, top: 200, size: 54, bold: true, color: [180, 180, 180] },
        { kind: 'text', text: 'Week 3 - Earth Science 101', x: 60, top: 260, size: 28, color: INK },
        { kind: 'text', text: 'Sample deck with planted problems, made up for Slide Check', x: 60, top: 500, size: 12, color: MUTED },
      ],
    },
    {
      // The bullets are written before the title, so a screen reader hears the title last.
      items: [
        { kind: 'text', text: '- Evaporation: the sun warms water into vapour', x: 60, top: 180, size: 26, color: INK },
        { kind: 'text', text: '- Condensation: vapour cools into clouds', x: 60, top: 230, size: 26, color: INK },
        { kind: 'text', text: '- Precipitation: water falls as rain or snow', x: 60, top: 280, size: 26, color: INK },
        { kind: 'text', text: 'Numbers on the next slide are made up for this sample.', x: 60, top: 500, size: 11, color: MUTED },
        { kind: 'text', text: 'Three stages', x: 60, top: 90, size: 40, bold: true, color: INK },
      ],
    },
    {
      items: [
        { kind: 'text', text: 'Where the water goes', x: 60, top: 90, size: 40, bold: true, color: INK },
        { kind: 'image', x: 60, top: 130, w: 450, h: 270, raster: chart },
        { kind: 'rect', x: 540, top: 200, w: 380, h: 60, color: [245, 208, 0] },
        { kind: 'text', text: 'Oceans hold almost all of it', x: 556, top: 240, size: 26, color: WHITE },
      ],
    },
    {
      items: [{ kind: 'image', x: 40, top: 180, w: 880, h: 176, raster: pictureOfWords(['QUIZ TIME', 'WHAT MAKES CLOUDS?'], INK, WHITE, 4) }],
    },
    compareSlide(),
  ],
}
