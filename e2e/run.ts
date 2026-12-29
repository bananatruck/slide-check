// Browser test of the production build in headless Chromium.
// Usage: pnpm build && pnpm e2e
// Chromium: set CHROMIUM_PATH, or install one with `pnpm exec playwright-core install chromium`.

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { chromium, type Page } from 'playwright-core'
import { serveDist } from './serve.ts'

const require = createRequire(import.meta.url)
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')

interface Result {
  name: string
  ok: boolean
  detail: string
}
const results: Result[] = []

async function test(name: string, body: () => Promise<string | undefined>): Promise<void> {
  try {
    const detail = (await body()) ?? ''
    results.push({ name, ok: true, detail })
  } catch (error) {
    results.push({ name, ok: false, detail: error instanceof Error ? error.message : String(error) })
  }
}

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

const SAMPLES: Record<string, string> = {
  'Sample deck with problems': 'water-cycle-with-problems.pdf',
  'Accessible sample deck': 'water-cycle-accessible.pdf',
}

async function loadSample(page: Page, label: string): Promise<void> {
  await page.getByRole('button', { name: label }).click()
  const file = SAMPLES[label] ?? ''
  await page.waitForFunction(
    (name) => document.getElementById('status')?.textContent.startsWith('Done.') === true && document.getElementById('results-heading')?.textContent === `Results for ${name}`,
    file,
    { timeout: 60_000 },
  )
}

async function findingsOf(page: Page, slide: number): Promise<string[]> {
  return page.locator(`#slide-${String(slide)} .finding`).evaluateAll((items) =>
    items.map((li) => [li.querySelector('strong')?.textContent ?? '', li.querySelector('.quote')?.textContent ?? '', li.querySelector('.measured')?.textContent ?? ''].join(' | ')),
  )
}

async function axe(page: Page): Promise<string[]> {
  await page.addScriptTag({ content: axeSource })
  return page.evaluate(async () => {
    const run = (window as unknown as { axe: { run: (ctx: Document, opts: object) => Promise<{ violations: { id: string; nodes: unknown[] }[] }> } }).axe.run
    const result = await run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } })
    return result.violations.map((v) => `${v.id} (${String(v.nodes.length)})`)
  })
}

const server = await serveDist()
// The landing page is the site's root; the app itself is at app/.
const root = `${server.origin}/slide-check/`
const url = `${root}app/`
const browser = await chromium.launch(process.env.CHROMIUM_PATH === undefined ? {} : { executablePath: process.env.CHROMIUM_PATH })

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  const page = await context.newPage()
  const foreign: string[] = []
  page.on('request', (request) => {
    const origin = new URL(request.url()).origin
    if (!request.url().startsWith('data:') && !request.url().startsWith('blob:') && origin !== server.origin) foreign.push(request.url())
  })
  const consoleErrors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  await page.goto(url)

  await test('landing page: renders with no axe-core violations, and its hero runs the app on the sample deck', async () => {
    const landing = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    const errors: string[] = []
    landing.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
    landing.on('request', (request) => {
      if (!/^(data|blob):/.test(request.url()) && new URL(request.url()).origin !== server.origin) errors.push(`request to ${request.url()}`)
    })
    await landing.goto(root)
    await landing.locator('#demo-result[data-state="result"]').waitFor({ timeout: 60_000 })
    const tag = (await landing.locator('#demo-result .finding .mark').textContent()) ?? ''
    const fix = (await landing.locator('#demo-result .finding p.fix').textContent()) ?? ''
    const status = (await landing.locator('#demo-status').textContent()) ?? ''
    const sample = (await landing.locator('.window-file').textContent()) ?? ''
    const alt = (await landing.locator('#demo-result img.thumb').getAttribute('alt')) ?? ''
    const violations = await axe(landing)
    await landing.close()
    assert(tag === '2.07:1', `hero tag ${tag}`)
    assert(fix.startsWith('How to fix it: This text measures 2.07:1'), fix)
    assert(status === 'Done. 8 findings on 4 of 5 slides, and 3 deck-level barriers.', status)
    assert(/sample/i.test(sample), `hero window is not labelled as a sample: ${sample}`)
    assert(alt.startsWith('Slide 1 of the sample deck as rendered, with numbered boxes'), alt)
    assert(violations.length === 0, violations.join(', '))
    assert(errors.length === 0, errors.join(' / '))
    return `${tag}; ${status}`
  })

  await test('landing page: the walkthrough pauses and plays again from its control', async () => {
    const landing = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await landing.goto(root)
    const toggle = landing.getByRole('button', { name: 'Pause the walkthrough' })
    await toggle.waitFor({ timeout: 60_000 })
    await toggle.click()
    const before = await landing.locator('#demo-result').getAttribute('data-state')
    // The replay holds a result for 8 s and runs on a 100 ms clock; paused, nothing may change for longer than that.
    await landing.waitForTimeout(9_500)
    const after = await landing.locator('#demo-result').getAttribute('data-state')
    const label = (await landing.locator('#demo-toggle').textContent()) ?? ''
    await landing.getByRole('button', { name: 'Play the walkthrough' }).click()
    await landing.locator('#demo-result[data-state="idle"]').waitFor({ timeout: 15_000 })
    await landing.close()
    assert(before === 'result' && after === 'result', `paused walkthrough went from ${String(before)} to ${String(after)}`)
    assert(label === 'Play the walkthrough', label)
    return 'paused, then played on'
  })

  await test('landing page: under reduced motion the hero is a still with no walkthrough control', async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
    const landing = await context.newPage()
    await landing.goto(root)
    await landing.locator('#demo-result[data-state="result"]').waitFor({ timeout: 60_000 })
    await landing.waitForTimeout(9_500)
    const state = await landing.locator('#demo-result').getAttribute('data-state')
    const toggleHidden = await landing.locator('#demo-toggle').isHidden()
    await context.close()
    assert(state === 'result', `the still changed to ${String(state)}`)
    assert(toggleHidden, 'the pause control shows under reduced motion')
    return 'still result, no control'
  })

  await test('landing page: turning on reduced motion while the walkthrough runs stops it on the result, with no walkthrough control', async () => {
    const landing = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await landing.goto(root)
    await landing.getByRole('button', { name: 'Pause the walkthrough' }).waitFor({ timeout: 60_000 })
    // As when a visitor turns on "reduce motion" in their system settings with the page open.
    await landing.emulateMedia({ reducedMotion: 'reduce' })
    // Longer than the 8 s the replay holds a result before it starts again.
    await landing.waitForTimeout(9_500)
    const state = await landing.locator('#demo-result').getAttribute('data-state')
    const toggleHidden = await landing.locator('#demo-toggle').isHidden()
    await landing.close()
    assert(state === 'result', `the walkthrough went on to ${String(state)}`)
    assert(toggleHidden, 'the walkthrough control still shows')
    return 'stopped on the result'
  })

  await test('landing page: when the sample cannot be checked, the page says so where a screen reader reads it, and stops saying it is checking', async () => {
    const landing = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await landing.route('**/samples/water-cycle-with-problems.pdf', (route) => route.fulfill({ status: 404, body: '' }))
    await landing.goto(root)
    await landing.locator('#demo-status[data-state="error"]').waitFor({ timeout: 60_000 })
    const waiting = await landing.locator('#proof-slide, #proof-fix, #proof-text, #story-reading').evaluateAll((slots) => slots.filter((s) => s.textContent.includes('Checking the sample deck')).map((s) => s.id))
    const note = (await landing.locator('#demo-note').textContent()) ?? ''
    const toggleHidden = await landing.locator('#demo-toggle').isHidden()
    await landing.close()
    assert(waiting.length === 0, `still say they are checking: ${waiting.join(', ')}`)
    assert(note.startsWith('The sample deck could not be checked in this tab'), note)
    assert(toggleHidden, 'the walkthrough control shows with nothing to walk through')
    return note
  })

  await test('landing page: "Open the app" leads to the app in one click, and the app links back', async () => {
    const landing = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await landing.goto(root)
    await landing.getByRole('banner').getByRole('link', { name: 'Open the app' }).click()
    await landing.locator('#file-input').waitFor({ timeout: 10_000 })
    const at = landing.url()
    await landing.getByRole('link', { name: 'About Slide Check' }).click()
    await landing.locator('#hero-h').waitFor({ timeout: 10_000 })
    const back = landing.url()
    await landing.close()
    assert(at === url, at)
    assert(back === root, back)
    return at
  })

  await test('landing page: dark colour scheme and 390 pixels wide, with no axe-core violations and nothing scrolling sideways', async () => {
    const landing = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' })
    await landing.goto(root)
    await landing.locator('#demo-result[data-state="result"]').waitFor({ timeout: 60_000 })
    const width = await landing.evaluate(() => document.documentElement.scrollWidth)
    const violations = await axe(landing)
    await landing.close()
    assert(width <= 390, `landing page is ${String(width)} pixels wide`)
    assert(violations.length === 0, violations.join(', '))
    return `${String(width)} px, no violations`
  })

  await test('start page has no axe-core violations', async () => {
    const violations = await axe(page)
    assert(violations.length === 0, violations.join(', '))
    return 'none'
  })

  await test('every control is reachable with the Tab key, in order', async () => {
    await page.reload()
    const seen: string[] = []
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press('Tab')
      seen.push(await page.evaluate(() => {
        const el = document.activeElement
        if (el === null) return ''
        return `${el.tagName.toLowerCase()}:${(el.getAttribute('id') ?? el.textContent).trim().slice(0, 40)}`
      }))
    }
    const expected = ['a:Skip to main content', 'input:file-input', 'button:Sample deck with problems', 'button:Accessible sample deck', 'summary:Settings']
    for (const [index, item] of expected.entries()) assert(seen[index] === item, `focus ${String(index + 1)} was ${seen[index] ?? 'nothing'}, expected ${item}; saw ${seen.join(' > ')}`)
    return seen.slice(0, 5).join(' > ')
  })

  await test('the problem sample can be run with the keyboard alone and focus moves to the results', async () => {
    await page.reload()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    await page.getByRole('status').filter({ hasText: /^Done\./ }).waitFor({ timeout: 60_000 })
    const focused = await page.evaluate(() => document.activeElement?.id)
    assert(focused === 'results-heading', `focus is on ${String(focused)}`)
    return (await page.getByRole('status').textContent()) ?? ''
  })

  await test('problem sample: contrast measured from rendered pixels', async () => {
    const s1 = await findingsOf(page, 1)
    const s3 = await findingsOf(page, 3)
    const s5 = await findingsOf(page, 5)
    const title = s1.find((f) => f.startsWith('Low contrast | "The Water Cycle"'))
    assert(title !== undefined, `slide 1: ${s1.join(' / ')}`)
    assert(title.includes('2.07:1, text #b4b4b4 on #ffffff; large text needs 3:1'), title)
    const band = s3.find((f) => f.startsWith('Low contrast | "Oceans hold almost all of it"'))
    assert(band !== undefined, `slide 3: ${s3.join(' / ')}`)
    assert(band.includes('text #ffffff on #f5d000'), band)
    assert(s5.length === 0, `slide 5 should be clear: ${s5.join(' / ')}`)
    return `${title} ; ${band}`
  })

  await test('problem sample: every planted problem is listed on its slide', async () => {
    const all: string[] = []
    for (let n = 1; n <= 5; n += 1) all.push(`${String(n)}: ${(await findingsOf(page, n)).map((f) => f.split(' | ')[0]).join(', ')}`)
    const expected = [
      '1: Text too small, Low contrast',
      '2: Text too small, Reading order out of place',
      '3: Low contrast, Image with no text alternative',
      '4: Image with no text alternative, Text only in a picture',
      '5: ',
    ]
    assert(JSON.stringify(all) === JSON.stringify(expected), all.join(' / '))
    const barriers = await page.locator('.barriers li strong').allTextContents()
    assert(barriers.join('') === 'No tags: No document language: No title: ', barriers.join(''))
    return all.join(' / ')
  })

  await test('each finding number is in the text a screen reader reads, matching the boxes named in the slide picture', async () => {
    const alt = (await page.locator('#slide-2 img.thumb').getAttribute('alt')) ?? ''
    const numbers = await page.locator('#slide-2 .finding .num').evaluateAll((spans) => spans.map((s) => (s.closest('[aria-hidden="true"]') === null ? s.textContent : '(hidden)')))
    assert(alt === 'Slide 2 as rendered, with numbered boxes marking findings 1, 2.', alt)
    assert(JSON.stringify(numbers) === JSON.stringify(['Finding 1', 'Finding 2']), numbers.join(' / '))
    return `${alt} ${numbers.join(', ')}`
  })

  await test('results page has no axe-core violations', async () => {
    const violations = await axe(page)
    assert(violations.length === 0, violations.join(', '))
    return 'none'
  })

  await test('the minimum size setting re-runs the checks', async () => {
    await page.locator('summary', { hasText: 'Settings' }).click()
    await page.getByLabel(/Smallest text size allowed/).fill('30')
    await page.getByLabel(/Smallest text size allowed/).press('Enter')
    await page.getByLabel(/Smallest text size allowed/).dispatchEvent('change')
    const s2 = await findingsOf(page, 2)
    const small = s2.filter((f) => f.startsWith('Text too small'))
    await page.getByLabel(/Smallest text size allowed/).fill('18')
    await page.getByLabel(/Smallest text size allowed/).dispatchEvent('change')
    assert(small.length === 4, `with 30 pt, slide 2 has ${String(small.length)} small-text findings`)
    return `${String(small.length)} lines under 30 pt on slide 2`
  })

  await test('a minimum size outside the 8 to 60 pt the setting allows is brought into range, shown in the field and said in the status line', async () => {
    const field = page.getByLabel(/Smallest text size allowed/)
    const seen: string[] = []
    for (const typed of ['2', '400', '']) {
      await field.fill(typed)
      await field.dispatchEvent('change')
      const status = (await page.getByRole('status').textContent()) ?? ''
      seen.push(`${typed || 'empty'} -> ${await field.inputValue()}: ${status.slice(status.indexOf('Smallest'))}`)
    }
    await field.fill('18')
    await field.dispatchEvent('change')
    const expected = [
      '2 -> 8: Smallest text size set to 8 pt: the setting takes 8 to 60 pt.',
      '400 -> 60: Smallest text size set to 60 pt: the setting takes 8 to 60 pt.',
      'empty -> 18: Smallest text size set to 18 pt: the setting takes 8 to 60 pt.',
    ]
    assert(JSON.stringify(seen) === JSON.stringify(expected), seen.join(' / '))
    return seen.join(' / ')
  })

  await test('the filter for slides with findings says what it shows', async () => {
    await page.getByLabel('Show only slides with findings').check()
    const shown = (await page.getByRole('status').textContent()) ?? ''
    const visible = await page.locator('section.slide:not([hidden])').count()
    await page.getByLabel('Show only slides with findings').uncheck()
    const all = (await page.getByRole('status').textContent()) ?? ''
    assert(visible === 4, `${String(visible)} slides visible`)
    assert(shown === 'Showing the 4 slides with findings, of 5.', shown)
    assert(all === 'Showing all 5 slides.', all)
    return `${shown} / ${all}`
  })

  let shownFixes = -1
  await test('every finding on screen says how to fix it', async () => {
    const findings = await page.locator('li.finding').count()
    shownFixes = await page.locator('li.finding p.fix').filter({ hasText: /^How to fix it: \S/ }).count()
    assert(findings > 0 && shownFixes === findings, `${String(shownFixes)} of ${String(findings)} findings say how to fix them`)
    return `${String(shownFixes)} of ${String(findings)}`
  })

  await test('the text version downloads with the repaired reading order', async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download as web page/ }).click()])
    const path = await download.path()
    const html = readFileSync(path, 'utf8')
    assert(download.suggestedFilename() === 'water-cycle-with-problems-text-version.html', download.suggestedFilename())
    assert(html.includes('<h2>Slide 2: <span dir="auto">Three stages</span></h2>'), 'slide 2 heading missing')
    assert(html.includes('Picture with no text alternative in the file.'), 'picture marker missing')
    assert(html.includes('For the author: barriers found and how to fix them'), 'author section missing')
    assert((html.match(/<strong>How to fix it:<\/strong>/g) ?? []).length === shownFixes, `${String(shownFixes)} findings on screen, advice in the download does not match`)
    return download.suggestedFilename()
  })

  await test('the downloaded text version has no axe-core violations', async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download as web page/ }).click()])
    const html = readFileSync(await download.path(), 'utf8')
    const doc = await browser.newPage()
    await doc.setContent(html)
    const violations = await axe(doc)
    await doc.close()
    assert(violations.length === 0, violations.join(', '))
    return 'none'
  })

  await test('accessible sample: no findings and no deck-level barriers', async () => {
    await loadSample(page, 'Accessible sample deck')
    const status = (await page.getByRole('status').textContent()) ?? ''
    assert(status === 'Done. 0 findings on 0 of 5 slides, and 0 deck-level barriers.', status)
    return status
  })

  await test('a PDF chosen with the file picker (printed by Chromium) is checked from its rendered pixels', async () => {
    await page.locator('#file-input').setInputFiles(join(import.meta.dirname, '..', 'tests', 'fixtures', 'chromium-slides.pdf'))
    await page.waitForFunction(() => document.getElementById('results-heading')?.textContent === 'Results for chromium-slides.pdf' && document.getElementById('status')?.textContent.startsWith('Done.') === true, undefined, { timeout: 60_000 })
    const s1 = await findingsOf(page, 1)
    const s2 = await findingsOf(page, 2)
    const grey = s1.find((f) => f.startsWith('Low contrast | "Then add the numerators."'))
    assert(grey !== undefined && grey.includes('text #999999 on #ffffff'), s1.join(' / '))
    assert(s2.length === 0, `slide 2 should be clear: ${s2.join(' / ')}`)
    return grey
  })

  await test('a file dropped or a sample chosen while a deck is being checked is not read, and not lost without a word', async () => {
    await page.getByRole('button', { name: 'Sample deck with problems' }).click()
    await page.waitForFunction(() => /^(Opening|Checking)/.test(document.getElementById('status')?.textContent ?? ''), undefined, { timeout: 30_000 })
    const reads = await page.evaluate(async () => {
      const read: string[] = []
      const fetchBefore = window.fetch.bind(window)
      window.fetch = (input, init) => {
        read.push(`fetch ${input instanceof Request ? input.url : input.toString()}`)
        return fetchBefore(input, init)
      }
      const file = new File(['%PDF-1.4'], 'dropped-late.pdf', { type: 'application/pdf' })
      file.arrayBuffer = () => {
        read.push('dropped-late.pdf')
        return File.prototype.arrayBuffer.call(file)
      }
      // A real DataTransfer hands out copies of its files, so the drop carries this File object itself.
      const event = new DragEvent('drop', { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'dataTransfer', { value: { files: [file] } })
      document.body.dispatchEvent(event)
      document.querySelector<HTMLButtonElement>('[data-sample="water-cycle-accessible.pdf"]')?.click()
      await new Promise((resolve) => setTimeout(resolve, 50))
      window.fetch = fetchBefore
      return read
    })
    assert(reads.length === 0, `read while busy: ${reads.join(', ')}`)
    await page.waitForFunction(() => document.getElementById('status')?.textContent.startsWith('Done.') === true && document.getElementById('results-heading')?.textContent === 'Results for water-cycle-with-problems.pdf', undefined, { timeout: 60_000 })
    const status = (await page.getByRole('status').textContent()) ?? ''
    assert(status.endsWith('dropped-late.pdf, water-cycle-accessible.pdf were not opened, because another deck was being checked. Drop or choose them again now.'), status)
    return status
  })

  await test('changing the minimum size while a deck is being checked does not say "Done." before the check ends, and the new size applies to it', async () => {
    await page.getByRole('button', { name: 'Accessible sample deck' }).click()
    await page.waitForFunction(() => /^(Opening|Checking)/.test(document.getElementById('status')?.textContent ?? ''), undefined, { timeout: 30_000 })
    const during = await page.evaluate(() => {
      const field = document.getElementById('min-size') as HTMLInputElement
      field.value = '30'
      field.dispatchEvent(new Event('change'))
      return document.getElementById('status')?.textContent ?? ''
    })
    await page.waitForFunction(() => document.getElementById('status')?.textContent.startsWith('Done.') === true && document.getElementById('results-heading')?.textContent === 'Results for water-cycle-accessible.pdf', undefined, { timeout: 60_000 })
    const small = await page.locator('li.finding').filter({ hasText: 'Text too small' }).count()
    await page.getByLabel(/Smallest text size allowed/).fill('18')
    await page.getByLabel(/Smallest text size allowed/).dispatchEvent('change')
    assert(/^(Opening|Checking)/.test(during), `the status line said "${during}" during the check`)
    assert(small > 0, 'the 30 pt minimum set during the check was not applied to its results')
    return `${during} / ${String(small)} lines under 30 pt`
  })

  await test('keyboard focus stays on the file picker when the chosen file cannot be read', async () => {
    await page.locator('#file-input').focus()
    await page.locator('#file-input').setInputFiles({ name: 'not-a-deck.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') })
    await page.waitForFunction(() => document.getElementById('status')?.textContent.startsWith('This file could not be read as a PDF') === true, undefined, { timeout: 30_000 })
    const focused = await page.evaluate(() => document.activeElement?.id ?? document.activeElement?.tagName)
    assert(focused === 'file-input', `focus is on ${focused}`)
    return focused
  })

  await test('a chosen file the browser cannot read, such as one moved since it was chosen, gets a message saying so', async () => {
    const uncaught: string[] = []
    const onError = (error: Error): void => {
      uncaught.push(error.message)
    }
    page.on('pageerror', onError)
    // The browser rejects the read with NotReadableError when the file changed or vanished on disk.
    // The override sits on File.prototype, over Blob's own method, and removes itself after one read.
    await page.evaluate(() => {
      Object.defineProperty(File.prototype, 'arrayBuffer', {
        configurable: true,
        value: () => {
          Reflect.deleteProperty(File.prototype, 'arrayBuffer')
          return Promise.reject(new DOMException('The requested file could not be read.', 'NotReadableError'))
        },
      })
    })
    await page.locator('#file-input').setInputFiles({ name: 'moved.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') })
    const status = await page
      .waitForFunction(() => document.getElementById('status')?.textContent.startsWith('moved.pdf could not be read') === true, undefined, { timeout: 10_000 })
      .then(() => page.getByRole('status').textContent())
      .catch(() => page.getByRole('status').textContent().then((text) => `status stayed "${text ?? ''}"`))
    page.off('pageerror', onError)
    assert(status?.startsWith('moved.pdf could not be read') === true, status ?? '')
    assert(uncaught.length === 0, `uncaught: ${uncaught.join(' / ')}`)
    return status
  })

  await test('nothing is fetched from another origin', () => {
    assert(foreign.length === 0, foreign.join(', '))
    return Promise.resolve('0 requests')
  })

  await test('no console errors', () => {
    assert(consoleErrors.length === 0, consoleErrors.join(' / '))
    return Promise.resolve('none')
  })

  await test('at 390 pixels wide nothing scrolls sideways', async () => {
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 } })
    await phone.goto(url)
    await loadSample(phone, 'Sample deck with problems')
    const width = await phone.evaluate(() => document.documentElement.scrollWidth)
    await phone.close()
    assert(width <= 390, `page is ${String(width)} pixels wide`)
    return `${String(width)} px`
  })

  await test('dark colour scheme has no axe-core violations', async () => {
    const dark = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' })
    await dark.goto(url)
    await loadSample(dark, 'Sample deck with problems')
    const violations = await axe(dark)
    await dark.close()
    assert(violations.length === 0, violations.join(', '))
    return 'none'
  })

  await test('works offline after the first visit', async () => {
    const offlineContext = await browser.newContext()
    const first = await offlineContext.newPage()
    await first.goto(url)
    await first.getByText(/^Ready to work offline/).waitFor({ timeout: 30_000 })
    await first.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: 30_000 })
    await offlineContext.setOffline(true)
    await first.reload()
    await first.getByText(/^You are offline\./).waitFor({ timeout: 10_000 })
    await loadSample(first, 'Sample deck with problems')
    const status = (await first.getByRole('status').textContent()) ?? ''
    await offlineContext.close()
    return `offline: ${status}`
  })

  await test('after a first visit to the landing page alone, it and the app work offline', async () => {
    const offlineContext = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const first = await offlineContext.newPage()
    await first.goto(root)
    await first.getByText(/^Ready to work offline/).waitFor({ timeout: 30_000 })
    await first.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: 30_000 })
    await offlineContext.setOffline(true)
    await first.reload()
    // The hero checks the sample deck again, from the saved copies of the page, pdf.js and the sample.
    await first.locator('#demo-result[data-state="result"]').waitFor({ timeout: 60_000 })
    const tag = (await first.locator('#demo-result .finding .mark').textContent()) ?? ''
    await first.getByRole('banner').getByRole('link', { name: 'Open the app' }).click()
    await first.locator('#file-input').waitFor({ timeout: 10_000 })
    await loadSample(first, 'Accessible sample deck')
    const status = (await first.getByRole('status').textContent()) ?? ''
    await offlineContext.close()
    assert(tag === '2.07:1', `offline hero tag ${tag}`)
    return `offline: hero ${tag}; app ${status}`
  })

  await test('privacy page: renders in light 1440px and dark 390px with no axe-core violations, no foreign requests, and no cookies or web storage', async () => {
    const privacyUrl = `${root}privacy/`
    const lightCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const lightPage = await lightCtx.newPage()
    const errors: string[] = []
    lightPage.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
    lightPage.on('request', (request) => {
      if (!/^(data|blob):/.test(request.url()) && new URL(request.url()).origin !== server.origin) errors.push(`request to ${request.url()}`)
    })
    await lightPage.goto(privacyUrl)
    const lightViolations = await axe(lightPage)
    const storage = await lightPage.evaluate(() => ({
      cookies: document.cookie,
      local: window.localStorage.length,
      session: window.sessionStorage.length,
    }))
    await lightCtx.close()

    const darkCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' })
    const darkPage = await darkCtx.newPage()
    await darkPage.goto(privacyUrl)
    const width = await darkPage.evaluate(() => document.documentElement.scrollWidth)
    const darkViolations = await axe(darkPage)
    await darkCtx.close()

    assert(lightViolations.length === 0, `light: ${lightViolations.join(', ')}`)
    assert(darkViolations.length === 0, `dark: ${darkViolations.join(', ')}`)
    assert(width <= 390, `privacy page is ${String(width)} pixels wide`)
    assert(errors.length === 0, errors.join(' / '))
    assert(storage.cookies === '' && storage.local === 0 && storage.session === 0, JSON.stringify(storage))
    return `${String(width)} px, 0 cookies, 0 web storage, no violations`
  })

  await test('landing page: nothing scrolls sideways on a 360px phone', async () => {
    const small = await browser.newPage({ viewport: { width: 360, height: 780 } })
    await small.goto(root)
    const width = await small.evaluate(() => document.documentElement.scrollWidth)
    await small.close()
    assert(width <= 360, `landing page is ${String(width)} pixels wide`)
    return undefined
  })

  await test('privacy page works offline after a first visit', async () => {
    const offlineContext = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const first = await offlineContext.newPage()
    await first.goto(`${root}privacy/`)
    await first.getByText(/^Ready to work offline/).waitFor({ timeout: 30_000 })
    await first.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: 30_000 })
    await offlineContext.setOffline(true)
    await first.reload()
    const heading = (await first.locator('main h1').textContent()) ?? ''
    await offlineContext.close()
    assert(heading === 'Privacy', heading)
    return `offline: ${heading}`
  })

  await test('SEO metadata, JSON-LD, robots.txt, sitemap.xml, and OG image are served cleanly', async () => {
    const checks: [string, string, boolean][] = [
      [root, 'https://bananatruck.github.io/slide-check/', true],
      [url, 'https://bananatruck.github.io/slide-check/app/', true],
      [`${root}privacy/`, 'https://bananatruck.github.io/slide-check/privacy/', false],
    ]
    const seoPage = await browser.newPage()
    for (const [pageUrl, expectedCanonical, expectJsonLd] of checks) {
      await seoPage.goto(pageUrl)
      const meta = await seoPage.evaluate(() => ({
        canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '',
        ogTitle: document.querySelector('meta[property="og:title"]')?.getAttribute('content') ?? '',
        ogImage: document.querySelector('meta[property="og:image"]')?.getAttribute('content') ?? '',
        twitterCard: document.querySelector('meta[name="twitter:card"]')?.getAttribute('content') ?? '',
        jsonLd: document.querySelector('script[type="application/ld+json"]')?.textContent ?? '',
      }))
      assert(meta.canonical === expectedCanonical, `${pageUrl} canonical: ${meta.canonical}`)
      assert(meta.ogTitle.length > 0 && meta.ogImage.endsWith('/og-image.png'), `${pageUrl} OG tags missing`)
      assert(meta.twitterCard === 'summary_large_image', `${pageUrl} twitter card: ${meta.twitterCard}`)
      if (expectJsonLd) {
        const parsed = JSON.parse(meta.jsonLd) as { '@type'?: string }
        assert(parsed['@type'] === 'WebApplication', `${pageUrl} JSON-LD type: ${String(parsed['@type'])}`)
      }
    }
    for (const path of ['robots.txt', 'sitemap.xml', 'og-image.png']) {
      const response = await seoPage.request.get(`${root}${path}`)
      assert(response.status() === 200, `${path} returned ${String(response.status())}`)
    }
    await seoPage.close()
    return '3 pages verified; robots.txt, sitemap.xml, og-image.png returned 200'
  })
} finally {
  await browser.close()
  await server.close()
}

for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail === '' ? '' : `\n      ${r.detail}`}`)
const failed = results.filter((r) => !r.ok).length
console.log(`\n${String(results.length - failed)} passed, ${String(failed)} failed`)
process.exitCode = failed === 0 ? 0 : 1
