// The page: choosing a deck, showing the results, and the downloads.

import './theme.css'
import './style.css'
import { analyse, checkDeck, type AnalysedDeck, type CheckedSlide } from './analyse.ts'
import { CHECK_NAMES, CHECK_ORDER, minSizeSetting, type CheckId, type Settings } from './checks.ts'
import { buildCompanion, companionHtml, companionText, downloadBase, type AuthorFixes } from './companion.ts'
import { deckBarriers } from './deck.ts'
import { describeError, tooLarge, unreadableFile } from './errors.ts'
import { BADGE_FONT } from './render.ts'
import { h, plural, renderFinding } from './view.ts'

function byId<T extends HTMLElement>(id: string, type: new () => T): T {
  const el = document.getElementById(id)
  if (!(el instanceof type)) throw new Error(`Missing element #${id}`)
  return el
}

const fileInput = byId('file-input', HTMLInputElement)
const minSize = byId('min-size', HTMLInputElement)
const status = byId('status', HTMLParagraphElement)
const results = byId('results', HTMLElement)
const resultsHeading = byId('results-heading', HTMLHeadingElement)
const deckSummary = byId('deck-summary', HTMLDivElement)
const slidesEl = byId('slides', HTMLDivElement)
const onlyProblems = byId('only-problems', HTMLInputElement)
const preview = byId('text-preview', HTMLPreElement)
const sampleNote = byId('sample-note', HTMLParagraphElement)

let current: AnalysedDeck | null = null
/** Whether the deck on screen is one of the made-up samples, which the results then say. */
let currentIsSample = false
let busy = false
/** The findings on screen, carried into the text version so its advice matches what is shown. */
let shownFixes: AuthorFixes | null = null
/** Files offered while a check was running, named in the status line when it ends. */
let notOpened: string[] = []

function settings(): Settings {
  // The field's own min and max, so the page and the checks agree on the range.
  return { minSize: minSizeSetting(minSize.value, Number(minSize.min), Number(minSize.max)) }
}

/** Sets the status line and its state, which the page shows by the shape of the bar beside it. */
function say(state: 'busy' | 'done' | 'error', text: string): void {
  status.dataset.state = state
  status.textContent = text
}

function setBusy(on: boolean): void {
  busy = on
  // aria-disabled rather than disabled: a disabled control loses keyboard focus, which would leave a
  // keyboard user at the top of the page after an error. Files offered while busy are named afterwards.
  for (const control of document.querySelectorAll<HTMLButtonElement | HTMLInputElement>('[data-sample], #file-input')) control.setAttribute('aria-disabled', String(on))
}

async function run(data: Uint8Array, fileName: string, sample = false): Promise<void> {
  if (busy) {
    notOpened.push(fileName)
    return
  }
  setBusy(true)
  say('busy', `Opening ${fileName}.`)
  try {
    let lastAnnounced = -1
    current = await analyse(data, fileName, (done, total) => {
      // Announce at most about ten times, so a screen reader is not flooded.
      const step = Math.max(1, Math.ceil(total / 10))
      if (done < total && (done % step === 0 || done === 0) && done !== lastAnnounced) {
        lastAnnounced = done
        say('busy', `Checking slide ${String(done + 1)} of ${String(total)}.`)
      }
    })
    currentIsSample = sample
    // The tags drawn on the slide pictures use the page's monospaced face; it is loaded before they are drawn.
    await document.fonts.load(BADGE_FONT).catch(() => undefined)
    show()
    resultsHeading.focus()
  } catch (error) {
    current = null
    results.hidden = true
    say('error', describeError(error))
  } finally {
    setBusy(false)
    if (notOpened.length > 0) {
      status.textContent = `${status.textContent} ${notOpened.join(', ')} ${notOpened.length === 1 ? 'was' : 'were'} not opened, because another deck was being checked. Drop or choose ${notOpened.length === 1 ? 'it' : 'them'} again now.`
      notOpened = []
    }
  }
}

function show(): void {
  if (current === null) return
  const checked = checkDeck(current, settings())
  const barriers = deckBarriers(current.deck, checked.map((s) => s.report.facts))
  const findingCount = checked.reduce((sum, s) => sum + s.report.findings.length, 0)
  const slidesWithFindings = checked.filter((s) => s.report.findings.length > 0).length
  resultsHeading.textContent = `Results for ${current.fileName}`
  sampleNote.hidden = !currentIsSample
  renderSummary(checked, barriers)
  renderSlides(checked)
  const companion = buildCompanion(current.deck, current.slides.map((s) => s.facts), current.fileName)
  shownFixes = authorFixes(checked, barriers)
  preview.textContent = companionText(companion, current.fileName, shownFixes)
  results.hidden = false
  say('done', `Done. ${plural(findingCount, 'finding')} on ${String(slidesWithFindings)} of ${plural(checked.length, 'slide')}, and ${plural(barriers.length, 'deck-level barrier')}.`)
}

function authorFixes(checked: readonly CheckedSlide[], barriers: readonly { name: string; detail: string }[]): AuthorFixes {
  return { deck: barriers, slides: checked.map((s) => ({ number: s.report.facts.pageNumber, findings: s.report.findings })) }
}

function renderSummary(checked: readonly CheckedSlide[], barriers: readonly { name: string; detail: string }[]): void {
  if (current === null) return
  const { deck } = current
  const facts = h(
    'dl',
    { class: 'facts' },
    h('dt', {}, 'Slides'),
    h('dd', {}, String(deck.pageCount)),
    h('dt', {}, 'Title'),
    h('dd', {}, deck.title ?? 'Not set'),
    h('dt', {}, 'Language'),
    h('dd', {}, deck.language ?? 'Not declared'),
    h('dt', {}, 'Tagged for screen readers'),
    h('dd', {}, deck.marked || checked.some((s) => s.report.facts.tagged) ? 'Yes' : 'No'),
  )
  const counts = new Map<CheckId, { findings: number; slides: number }>()
  for (const id of CHECK_ORDER) counts.set(id, { findings: 0, slides: 0 })
  for (const slide of checked) {
    const seen = new Set<CheckId>()
    for (const f of slide.report.findings) {
      const entry = counts.get(f.check)
      if (entry === undefined) continue
      entry.findings += 1
      if (!seen.has(f.check)) entry.slides += 1
      seen.add(f.check)
    }
  }
  const table = h(
    'table',
    { class: 'counts' },
    h('caption', {}, 'Findings by check'),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Check'), h('th', { scope: 'col' }, 'Findings'), h('th', { scope: 'col' }, 'Slides'))),
    h(
      'tbody',
      {},
      ...CHECK_ORDER.map((id) => {
        const c = counts.get(id) ?? { findings: 0, slides: 0 }
        return h('tr', {}, h('th', { scope: 'row' }, CHECK_NAMES[id]), h('td', {}, String(c.findings)), h('td', {}, String(c.slides)))
      }),
    ),
  )
  const deckList =
    barriers.length === 0
      ? h('p', {}, 'No deck-level barriers: the file declares a title, a language and tags.')
      : h('ul', { class: 'barriers' }, ...barriers.map((b) => h('li', {}, h('strong', {}, `${b.name}: `), b.detail)))
  deckSummary.replaceChildren(h('h3', {}, 'The deck as a whole'), facts, deckList, table)
}

function renderSlides(checked: readonly CheckedSlide[]): void {
  const sections = checked.map(({ report, thumbnail }) => {
    const n = report.facts.pageNumber
    const id = `slide-${String(n)}`
    const boxed = report.findings.map((f, i) => (f.box === null ? null : i + 1)).filter((x): x is number => x !== null)
    const alt =
      boxed.length === 0
        ? `Slide ${String(n)} as rendered.`
        : `Slide ${String(n)} as rendered, with numbered boxes marking finding${boxed.length === 1 ? '' : 's'} ${boxed.join(', ')}.`
    const body =
      report.findings.length === 0
        ? h('p', { class: 'clear' }, 'No barriers found by these checks.')
        : h('ol', { class: 'findings' }, ...report.findings.map(renderFinding))
    return h(
      'section',
      { class: 'slide', id, 'aria-labelledby': `${id}-heading`, 'data-findings': String(report.findings.length) },
      h('h3', { id: `${id}-heading` }, `Slide ${String(n)}`, h('span', { class: 'count' }, ` (${plural(report.findings.length, 'finding')})`)),
      h(
        'div',
        { class: 'slide-body' },
        h('img', { class: 'thumb', src: thumbnail, alt, width: '800', height: String(Math.max(1, Math.round((800 * report.facts.height) / report.facts.width))) }),
        h('div', { class: 'slide-text' }, body, report.notes.length > 0 && h('ul', { class: 'notes', 'aria-label': `Notes for slide ${String(n)}` }, ...report.notes.map((note) => h('li', {}, note)))),
      ),
    )
  })
  slidesEl.replaceChildren(...sections)
  applyFilter()
}

function applyFilter(): void {
  for (const section of slidesEl.querySelectorAll<HTMLElement>('section.slide')) {
    section.hidden = onlyProblems.checked && section.dataset.findings === '0'
  }
}

function download(content: string, type: string, name: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = h('a', { href: url, download: name })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 1000)
}

function companionFor(): { base: string; html: string; text: string } | null {
  if (current === null) return null
  const companion = buildCompanion(current.deck, current.slides.map((s) => s.facts), current.fileName)
  const fixes = shownFixes ?? { deck: [], slides: [] }
  const base = downloadBase(current.fileName)
  return { base, html: companionHtml(companion, current.fileName, fixes), text: companionText(companion, current.fileName, fixes) }
}

byId('download-html', HTMLButtonElement).addEventListener('click', () => {
  const c = companionFor()
  if (c !== null) download(c.html, 'text/html;charset=utf-8', `${c.base}-text-version.html`)
})
byId('download-text', HTMLButtonElement).addEventListener('click', () => {
  const c = companionFor()
  if (c !== null) download(c.text, 'text/plain;charset=utf-8', `${c.base}-text-version.txt`)
})

async function readFile(file: File): Promise<void> {
  // aria-disabled does not stop a file being chosen or dropped, so a file offered during a check is
  // refused here, before it is read into memory, and named when the check ends.
  if (busy) {
    notOpened.push(file.name)
    return
  }
  // Checked before the file is read, so an oversized file never fills the tab's memory.
  const refusal = tooLarge(file.size)
  if (refusal !== null) {
    say('error', refusal)
    return
  }
  let data: Uint8Array
  try {
    data = new Uint8Array(await file.arrayBuffer())
  } catch {
    // Otherwise the rejection goes unhandled and the status line keeps whatever it said before.
    say('error', unreadableFile(file.name))
    return
  }
  await run(data, file.name)
}

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0]
  if (file === undefined) return
  void readFile(file).finally(() => {
    // Lets the same file be chosen again after it has been edited and exported anew.
    fileInput.value = ''
  })
})

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-sample]')) {
  button.addEventListener('click', () => {
    const name = button.dataset.sample ?? ''
    // Refused before it is fetched, like a file offered during a check.
    if (busy) {
      notOpened.push(name)
      return
    }
    void (async () => {
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}samples/${name}`)
        if (!response.ok) throw new Error(`the sample could not be loaded (HTTP ${String(response.status)})`)
        await run(new Uint8Array(await response.arrayBuffer()), name, true)
      } catch (error) {
        say('error', describeError(error))
      }
    })()
  })
}

minSize.addEventListener('change', () => {
  const used = settings().minSize
  // A size brought into range, or the default for an empty field, is shown in the field and said.
  const adjusted = minSize.value.trim() === '' || Number(minSize.value) !== used
  if (adjusted) minSize.value = String(used)
  // During a check the deck on screen is the previous one: redrawing it would say "Done." while the
  // check runs on. The check shows its results with the setting as it is when it ends.
  if (busy) return
  if (current !== null) show()
  if (adjusted) {
    const note = `Smallest text size set to ${String(used)} pt: the setting takes ${minSize.min} to ${minSize.max} pt.`
    say('done', current === null ? note : `${status.textContent} ${note}`)
  }
})
onlyProblems.addEventListener('change', () => {
  applyFilter()
  const slides = slidesEl.querySelectorAll<HTMLElement>('section.slide')
  const shown = [...slides].filter((section) => !section.hidden).length
  say('done', onlyProblems.checked ? `Showing the ${plural(shown, 'slide')} with findings, of ${String(slides.length)}.` : `Showing all ${plural(slides.length, 'slide')}.`)
})

const dropZone = byId('drop-zone', HTMLDivElement)
let dragDepth = 0

document.addEventListener('dragenter', (event) => {
  event.preventDefault()
  dragDepth += 1
  dropZone.classList.add('is-dragging')
})
document.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) dropZone.classList.remove('is-dragging')
})
document.addEventListener('dragover', (event) => {
  event.preventDefault()
})
document.addEventListener('drop', (event) => {
  event.preventDefault()
  dragDepth = 0
  dropZone.classList.remove('is-dragging')
  const file = event.dataTransfer?.files[0]
  if (file !== undefined) void readFile(file)
})

const offline = byId('offline-status', HTMLParagraphElement)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker
    .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
    .then(() => navigator.serviceWorker.ready)
    .then(() => {
      offline.textContent = 'Ready to work offline: this page and both sample decks are saved in this browser.'
    })
    .catch(() => {
      offline.textContent = 'Offline use is not available in this browser.'
    })
} else {
  offline.textContent = 'Offline use is not available here.'
}

const network = byId('network-status', HTMLParagraphElement)
function updateNetwork(): void {
  network.hidden = navigator.onLine
}
window.addEventListener('online', updateNetwork)
window.addEventListener('offline', updateNetwork)
updateNetwork()
