// Captures the submission screenshots and the demo video from the production build.
// Usage: pnpm build && CHROMIUM_PATH=/path/to/chrome node scripts/demo/capture.ts
// Writes to .cache/demo/: screenshots/*.png, demo.srt, demo.mp4 (1920x1080, captions burned in), thumbnail.png.
// Every frame is a screenshot of the real app at that moment; captions describe what is on screen.

import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'
import { serveDist } from '../../e2e/serve.ts'

const OUT = join(import.meta.dirname, '..', '..', '.cache', 'demo')
const FRAMES = join(OUT, 'frames')
const SHOTS = join(OUT, 'screenshots')
const CSS_WIDTH = 1280
const SCALE = 1.5
const PAGE_PX = 940 // the page area in video pixels; the caption bar below it makes 1080
const BAR = 140
const CSS_HEIGHT = Math.round(PAGE_PX / SCALE)

interface Frame {
  file: string
  seconds: number
  caption: string
}

const frames: Frame[] = []
/** The frame the thumbnail is cut from. */
let thumbnailFrame = 0

async function hold(page: Page, seconds: number, caption: string): Promise<void> {
  const file = join(FRAMES, `${String(frames.length).padStart(3, '0')}.png`)
  await page.screenshot({ path: file })
  frames.push({ file, seconds, caption })
}

async function waitDone(page: Page, file: string): Promise<void> {
  await page.waitForFunction(
    (name) => document.getElementById('status')?.textContent.startsWith('Done.') === true && document.getElementById('results-heading')?.textContent === `Results for ${name}`,
    file,
    { timeout: 60_000 },
  )
}

async function scrollTo(page: Page, selector: string, offset = 12): Promise<void> {
  await page.evaluate(
    ([sel, off]) => {
      const el = document.querySelector(sel)
      if (el !== null) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - (off), behavior: 'instant' })
    },
    [selector, offset] as const,
  )
}

/** Scrolls the text version preview so the line that starts with `text` is at its top. */
async function scrollPreviewTo(page: Page, text: string): Promise<void> {
  await page.locator('#text-preview').evaluate((el, wanted) => {
    const node = el.firstChild
    const at = el.textContent.indexOf(wanted)
    if (node === null || at < 0) return
    const range = document.createRange()
    range.setStart(node, at)
    range.setEnd(node, at + wanted.length)
    el.scrollTop += range.getBoundingClientRect().top - el.getBoundingClientRect().top - 12
  }, text)
}

function srtTime(seconds: number): string {
  const ms = Math.round(seconds * 1000)
  const pad = (n: number, w = 2): string => String(n).padStart(w, '0')
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`
}

async function screenshots(browser: Browser, url: string): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  await page.goto(url)
  await page.screenshot({ path: join(SHOTS, '8-start-page-file-stays-on-device.png') })
  await page.getByRole('button', { name: 'Sample deck with problems' }).click()
  await waitDone(page, 'water-cycle-with-problems.pdf')
  await scrollTo(page, '#status')
  await page.screenshot({ path: join(SHOTS, '1-summary-problem-sample.png') })
  await page.locator('#slide-1').screenshot({ path: join(SHOTS, '2-slide-1-contrast-and-small-text.png') })
  await page.locator('#slide-2').screenshot({ path: join(SHOTS, '3-slide-2-reading-order.png') })
  await page.locator('#slide-4').screenshot({ path: join(SHOTS, '4-slide-4-text-only-in-a-picture.png') })
  await page.locator('summary', { hasText: 'Preview the text version' }).click()
  await page.locator('#text-version-heading').locator('..').screenshot({ path: join(SHOTS, '5-text-version.png') })
  await page.getByRole('button', { name: 'Accessible sample deck' }).click()
  await waitDone(page, 'water-cycle-accessible.pdf')
  await page.locator('#slide-3').screenshot({ path: join(SHOTS, '6-accessible-sample-alt-text-shown.png') })
  await page.close()

  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
  await phone.goto(url)
  await phone.getByRole('button', { name: 'Sample deck with problems' }).click()
  await waitDone(phone, 'water-cycle-with-problems.pdf')
  await scrollTo(phone, '#slide-1')
  await phone.screenshot({ path: join(SHOTS, '7-phone-390-pixels.png') })
  await phone.close()
}

async function video(browser: Browser, url: string): Promise<void> {
  const context = await browser.newContext({ viewport: { width: CSS_WIDTH, height: CSS_HEIGHT }, deviceScaleFactor: SCALE })
  const page = await context.newPage()
  await page.goto(url)
  await page.getByText(/^Ready to work offline/).waitFor({ timeout: 30_000 })
  await hold(page, 7, 'Slide Check finds the reading barriers in a lecture slide PDF. The file is read in this browser tab and never uploaded.')

  await page.keyboard.press('Tab')
  await hold(page, 3, 'Everything works from the keyboard. Tab first reaches a skip link...')
  await page.keyboard.press('Tab')
  await hold(page, 3, '...then the file picker for your own PDF...')
  await page.keyboard.press('Tab')
  await hold(page, 4, '...then a made-up sample deck with planted problems. Enter runs it.')
  await page.keyboard.press('Enter')
  await waitDone(page, 'water-cycle-with-problems.pdf')
  await scrollTo(page, '#status')
  await hold(page, 7, 'Each slide was rendered and measured in the browser: 8 findings on 4 of 5 slides, and 3 problems with the file as a whole.')
  await scrollTo(page, '#deck-summary .barriers')
  await hold(page, 8, 'The whole file: no tags, no document language and no title. The table counts findings by check.')

  await scrollTo(page, '#slide-1')
  await hold(page, 9, 'Slide 1: the grey title measures 2.07:1 from the rendered pixels, under the 3:1 that WCAG asks for large text.')
  await hold(page, 7, 'The footer is 12 pt, read from the PDF text layer, under the 18 pt minimum in Settings. Numbered boxes mark each finding.')
  await scrollTo(page, '#slide-1 .finding:nth-child(1) .fix', 16)
  thumbnailFrame = frames.length
  await hold(page, 9, 'Each finding says how to fix it: the size to reach, or the ratio to reach and which way to move the colours.')
  await scrollTo(page, '#slide-2')
  await hold(page, 9, 'Slide 2: the title is written last in the file, so a screen reader reads it 5th of 5, after the lines below it.')
  await scrollTo(page, '#slide-2 .finding:nth-child(2)', 60)
  await hold(page, 8, 'The fix names the line to move in the reading order. A note lists the exact order a screen reader gets.')
  await scrollTo(page, '#slide-3')
  await hold(page, 8, 'Slide 3: white on yellow measures 1.51:1, and the chart has no text alternative because the PDF has no tags.')
  await scrollTo(page, '#slide-3 .finding:nth-child(2)', 60)
  await hold(page, 8, 'For the chart: where alt text is added, and that the PDF must be exported with tags for it to reach the reader.')
  await scrollTo(page, '#slide-4')
  await hold(page, 9, 'Slide 4 is a picture of words with no text layer, so a screen reader gets nothing. The tool does not read pictures, and says so.')
  await scrollTo(page, '#slide-5')
  await hold(page, 5, 'Slide 5, light text on navy, passes. Contrast comes from pixels, not from assuming a white page.')

  await scrollTo(page, '#text-version-heading')
  await page.locator('summary', { hasText: 'Preview the text version' }).click()
  await scrollTo(page, '#text-version-heading')
  await hold(page, 5, 'The text version: one heading per slide, reading order repaired, every picture marked.')
  await scrollPreviewTo(page, 'Slide 2: Three stages')
  await hold(page, 8, 'Slide 2 now starts with its title. Save it as HTML or plain text to read offline, with a screen reader or at any size.')
  await scrollPreviewTo(page, 'For the author')
  await hold(page, 7, 'It ends with a section for the deck\'s author: every barrier, measured, with how to fix it.')

  await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  })
  await page.locator('summary', { hasText: 'Settings' }).click()
  await page.getByLabel(/Smallest text size allowed/).fill('28')
  await page.getByLabel(/Smallest text size allowed/).dispatchEvent('change')
  await hold(page, 4, 'Settings: raise the minimum text size to 28 pt...')
  await scrollTo(page, '#deck-summary .counts')
  const tooSmall = await page.locator('#deck-summary .counts tbody tr').first().locator('td').first().textContent()
  await hold(page, 5, `...and the checks run again on the same measurements: ${tooSmall ?? '?'} lines are now too small.`)

  await page.evaluate(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  })
  await page.getByLabel(/Smallest text size allowed/).fill('18')
  await page.getByLabel(/Smallest text size allowed/).dispatchEvent('change')
  await page.getByRole('button', { name: 'Accessible sample deck' }).click()
  await waitDone(page, 'water-cycle-accessible.pdf')
  await scrollTo(page, '#status')
  await hold(page, 7, 'The accessible sample deck has tags, a language, a title and alt text: no findings.')
  await scrollTo(page, '#slide-3')
  await hold(page, 6, 'Alt text that exists is shown for a person to judge. It is not graded.')

  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button', { name: 'Sample deck with problems' }).click()
  await waitDone(page, 'water-cycle-with-problems.pdf')
  await scrollTo(page, '#status')
  await hold(page, 6, 'Network off: the page reloads from the copy saved in this browser and still checks a deck...')
  await page.getByText(/^You are offline\./).waitFor()
  await page.getByText(/^Ready to work offline/).waitFor({ timeout: 30_000 })
  await page.evaluate(() => {
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' })
  })
  await hold(page, 5, '...and the page says it is offline. It works offline after the first visit.')
  await context.setOffline(false)

  await page.setContent(
    `<body style="margin:0;background:#3a3a3a;display:flex;justify-content:center;align-items:center;height:100vh">` +
      `<iframe src="${url}" title="Slide Check at 390 pixels wide" style="width:390px;height:600px;border:0;background:#fff"></iframe></body>`,
  )
  const frame = page.frameLocator('iframe')
  await frame.getByRole('button', { name: 'Sample deck with problems' }).click()
  await page.frames()[1]?.waitForFunction(() => document.getElementById('status')?.textContent.startsWith('Done.') === true, undefined, { timeout: 60_000 })
  await frame.locator('#slide-2').evaluate((el) => {
    el.scrollIntoView()
  })
  await hold(page, 7, 'At 390 pixels wide the layout becomes one column with nothing scrolling sideways.')

  await page.goto(url)
  await page.getByText(/^Ready to work offline/).waitFor({ timeout: 30_000 })
  await scrollTo(page, '#about-heading')
  await hold(page, 8, 'The page states its limits: contrast is an estimate, decoration is the author\'s call, pictures are not read. MIT licence, built on pdf.js.')
  await context.close()

  // Captions, timed to the frames.
  let t = 0
  const srt: string[] = []
  frames.forEach((frame, i) => {
    srt.push(String(i + 1), `${srtTime(t)} --> ${srtTime(t + frame.seconds)}`, frame.caption, '')
    t += frame.seconds
  })
  writeFileSync(join(OUT, 'demo.srt'), srt.join('\n'))
  const style = 'FontName=DejaVu Sans,FontSize=12,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=0,Shadow=0,Alignment=2,MarginV=8,MarginL=20,MarginR=20'
  // Each screenshot is one still input held for its duration; the concat filter joins them exactly.
  const inputs = frames.flatMap((f) => ['-loop', '1', '-framerate', '12', '-t', String(f.seconds), '-i', f.file])
  const joined = frames.map((_, i) => `[${String(i)}:v]scale=1920:${String(PAGE_PX)},setsar=1[v${String(i)}]`).join(';')
  const chain = `${joined};${frames.map((_, i) => `[v${String(i)}]`).join('')}concat=n=${String(frames.length)}:v=1:a=0,pad=1920:${String(PAGE_PX + BAR)}:0:0:black,subtitles=${join(OUT, 'demo.srt')}:force_style='${style}',format=yuv420p[out]`
  execFileSync('ffmpeg', [
    '-y', '-hide_banner', '-loglevel', 'error',
    ...inputs,
    '-filter_complex', chain, '-map', '[out]',
    '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '30', '-r', '12', '-tune', 'stillimage', '-movflags', '+faststart',
    join(OUT, 'demo.mp4'),
  ])
  // The thumbnail: the chosen frame without its caption bar, cut to 16:9 from the middle and scaled to 1280x720.
  const thumb = frames[thumbnailFrame]?.file ?? frames[0]?.file ?? ''
  execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', thumb, '-vf', `scale=1920:${String(PAGE_PX)},crop=${String(Math.round((PAGE_PX * 16) / 9))}:${String(PAGE_PX)},scale=1280:720`, join(OUT, 'thumbnail.png')])
  console.log(`Video: ${String(t)} seconds, ${String(frames.length)} frames, captions in demo.srt`)
}

rmSync(OUT, { recursive: true, force: true })
mkdirSync(FRAMES, { recursive: true })
mkdirSync(SHOTS, { recursive: true })
const server = await serveDist()
// The landing page is the site's root; the app being recorded is at app/.
const url = `${server.origin}/slide-check/app/`
const browser = await chromium.launch(process.env.CHROMIUM_PATH === undefined ? {} : { executablePath: process.env.CHROMIUM_PATH })
try {
  await screenshots(browser, url)
  await video(browser, url)
} finally {
  await browser.close()
  await server.close()
}
