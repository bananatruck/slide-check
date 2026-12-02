// Writes tests/fixtures/chromium-slides.pdf: two made-up slides laid out in HTML and printed to a
// tagged PDF by headless Chromium. It checks the extractor against a real PDF producer, with
// embedded subset fonts, rather than only the hand-written samples.
// Usage: CHROMIUM_PATH=/path/to/chrome node scripts/make-chromium-fixture.ts

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

// A 4 by 4 pixel PNG.
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEklEQVR4nGP4z8AARAwM/xkYAEXmA/2T6mRMAAAAAElFTkSuQmCC'

const html = `<!DOCTYPE html><html lang="en"><head><title>Made-up lesson: fractions</title><style>
@page { size: 960px 540px; margin: 0 }
body { margin: 0; font-family: sans-serif }
section { width: 960px; height: 540px; position: relative; page-break-after: always; overflow: hidden }
h1 { position: absolute; left: 60px; top: 30px; margin: 0; font-size: 40px }
p { position: absolute; left: 60px; margin: 0 }
</style></head><body>
<section>
  <h1>Adding fractions</h1>
  <p style="top: 140px; font-size: 28px">Find a common denominator first.</p>
  <p style="top: 200px; font-size: 28px; color: #999999">Then add the numerators.</p>
  <p style="top: 480px; font-size: 12px">Made-up example slide for a test.</p>
</section>
<section style="background: #1b1b1b">
  <h1 style="color: #f0f0f0">Check your answer</h1>
  <p style="top: 140px; font-size: 28px; color: #f0f0f0">Simplify the result.</p>
  <img alt="A number line from 0 to 1 marked in quarters" style="position: absolute; left: 600px; top: 150px; width: 200px; height: 120px" src="${PIXEL}">
</section>
<section>
  <h1>Practice</h1>
  <p style="top: 140px; font-size: 28px">Try the three questions on the sheet.</p>
  <img alt="" style="position: absolute; left: 600px; top: 300px; width: 200px; height: 120px" src="${PIXEL}">
</section>
</body></html>`

const browser = await chromium.launch(process.env.CHROMIUM_PATH === undefined ? {} : { executablePath: process.env.CHROMIUM_PATH })
const page = await browser.newPage()
await page.setContent(html)
const pdf = await page.pdf({ width: '960px', height: '540px', printBackground: true, tagged: true })
await browser.close()
writeFileSync(join(import.meta.dirname, '..', 'tests', 'fixtures', 'chromium-slides.pdf'), pdf)
console.log(`Wrote ${String(pdf.length)} bytes`)
