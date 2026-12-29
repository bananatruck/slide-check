// The landing page. Its hero runs the real app on the built-in sample deck with problems, in this tab,
// and shows slide 1 with its measured contrast finding using the app's own drawing and finding view.
// The deck is checked once when the page opens; the walkthrough on a loop replays that check, with the
// progress messages it really gave. Every finding on the page comes from that check.

import './theme.css'
import './style.css'
import './summits.css'
import './landing.css'
import { analyse, checkDeck, type AnalysedDeck, type CheckedSlide } from './analyse.ts'
import { CHECK_NAMES, DEFAULT_SETTINGS, type Finding } from './checks.ts'
import { buildCompanion, companionText } from './companion.ts'
import { deckBarriers } from './deck.ts'
import { BADGE_FONT } from './render.ts'
import { h, plural, renderFinding } from './view.ts'

const SAMPLE = 'water-cycle-with-problems.pdf'

const $ = (id: string): HTMLElement => {
  const el = document.getElementById(id)
  if (el === null) throw new Error(`Missing element #${id}`)
  return el
}

// Read live, not once: a visitor can turn on reduced motion in their system settings with the page open.
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
const status = $('demo-status')
const result = $('demo-result')
const press = $('demo-press')
const toggle = $('demo-toggle') as HTMLButtonElement
const panel = document.getElementById('demo')

interface Checked {
  readonly analysed: AnalysedDeck
  readonly slides: readonly CheckedSlide[]
  /** The status lines the app showed during the check, in order, ending with its "Done." line. */
  readonly messages: readonly string[]
}

/** The same status lines the app writes (src/main.ts), so the replay shows what the app says. */
async function checkSample(): Promise<Checked> {
  const response = await fetch(`${import.meta.env.BASE_URL}samples/${SAMPLE}`)
  if (!response.ok) throw new Error(`the sample could not be loaded (HTTP ${String(response.status)})`)
  const messages = [`Opening ${SAMPLE}.`]
  let lastAnnounced = -1
  const analysed = await analyse(new Uint8Array(await response.arrayBuffer()), SAMPLE, (done, total) => {
    const step = Math.max(1, Math.ceil(total / 10))
    if (done < total && (done % step === 0 || done === 0) && done !== lastAnnounced) {
      lastAnnounced = done
      messages.push(`Checking slide ${String(done + 1)} of ${String(total)}.`)
      status.textContent = messages[messages.length - 1] ?? ''
    }
  })
  await document.fonts.load(BADGE_FONT).catch(() => undefined)
  const slides = checkDeck(analysed, DEFAULT_SETTINGS)
  const barriers = deckBarriers(analysed.deck, slides.map((s) => s.report.facts))
  const findingCount = slides.reduce((sum, s) => sum + s.report.findings.length, 0)
  const withFindings = slides.filter((s) => s.report.findings.length > 0).length
  messages.push(`Done. ${plural(findingCount, 'finding')} on ${String(withFindings)} of ${plural(slides.length, 'slide')}, and ${plural(barriers.length, 'deck-level barrier')}.`)
  return { analysed, slides, messages }
}

function slidePicture(slide: CheckedSlide, className = 'thumb'): HTMLImageElement {
  const { facts, findings } = slide.report
  const boxed = findings.map((f, i) => (f.box === null ? null : i + 1)).filter((x): x is number => x !== null)
  const alt =
    boxed.length === 0
      ? `Slide ${String(facts.pageNumber)} of the sample deck as rendered.`
      : `Slide ${String(facts.pageNumber)} of the sample deck as rendered, with numbered boxes marking finding${boxed.length === 1 ? '' : 's'} ${boxed.join(', ')}.`
  return h('img', { class: className, src: slide.thumbnail, alt, width: '800', height: String(Math.max(1, Math.round((800 * facts.height) / facts.width))) })
}

/** The finding the hero shows: slide 1's measured contrast finding, with its number in the slide's list. */
function heroFinding(slide: CheckedSlide): { finding: Finding; index: number } | null {
  const index = slide.report.findings.findIndex((f) => f.check === 'low-contrast')
  const finding = slide.report.findings[index]
  return finding === undefined ? null : { finding, index }
}

function showIdle(): void {
  result.dataset.state = 'idle'
  result.replaceChildren(h('p', { class: 'demo-idle' }, 'The slides and their findings appear here.'))
  status.textContent = ''
  delete status.dataset.state
  press.classList.remove('pressed')
}

function lockResultHeight(): void {
  if (result.dataset.state !== 'result') return
  result.style.minHeight = ''
  const height = Math.ceil(result.getBoundingClientRect().height)
  if (height > 0) result.style.minHeight = `${String(height)}px`
}

function showResult(checked: Checked): void {
  const slide = checked.slides[0]
  if (slide === undefined) return
  const shown = heroFinding(slide)
  status.dataset.state = 'done'
  status.textContent = checked.messages[checked.messages.length - 1] ?? ''
  result.dataset.state = 'result'
  result.replaceChildren(
    h('p', { class: 'demo-slide-head' }, h('strong', {}, 'Slide 1'), ` (${plural(slide.report.findings.length, 'finding')})`),
    h(
      'div',
      { class: 'demo-slide' },
      slidePicture(slide),
      shown === null ? h('p', { class: 'clear' }, 'No barriers found by these checks.') : h('ol', { class: 'findings' }, renderFinding(shown.finding, shown.index)),
    ),
  )
  // Keep the stage height stable during walkthrough replays without clipping at any zoom level.
  requestAnimationFrame(lockResultHeight)
}

function showError(error: unknown): void {
  const reason = error instanceof Error ? error.message : String(error)
  status.dataset.state = 'error'
  status.textContent = `Could not check the sample: ${reason}`
  press.classList.remove('pressed')
  // The window's body is inert, hidden from screen readers, so the caption outside it says what happened.
  $('demo-note').textContent = `The sample deck could not be checked in this tab: ${reason}. The live parts of this page have nothing to show; open the app to check a deck of your own.`
  // Every place that waits for the check stops saying it is checking.
  for (const id of ['proof-slide', 'proof-fix', 'proof-text', 'story-reading']) {
    const slot = $(id)
    const waiting = slot.querySelector('.proof-wait, .story-wait') ?? slot
    waiting.textContent = 'Not shown: the sample deck could not be checked in this tab.'
  }
}

/** Fills the proofs and the example from the same check, once. */
function fillPage(checked: Checked): void {
  const { analysed, slides } = checked
  const s2 = slides[1]
  const s3 = slides[2]
  if (s3 !== undefined) $('proof-slide').replaceChildren(slidePicture(s3, 'thumb proof-thumb'))
  if (s2 !== undefined) {
    $('proof-fix').replaceChildren(h('ol', { class: 'findings' }, ...s2.report.findings.map(renderFinding)))
  }
  const companion = buildCompanion(analysed.deck, analysed.slides.map((s) => s.facts), analysed.fileName)
  $('proof-text').textContent = companionText(companion, analysed.fileName).split('\n').slice(0, 18).join('\n')
  const first = slides[0]
  const shown = first === undefined ? null : heroFinding(first)
  if (shown !== null) {
    const { finding } = shown
    $('story-reading').replaceChildren(
      h('span', { class: 'story-num' }, finding.mark),
      h('span', { class: 'story-label' }, h('strong', {}, CHECK_NAMES[finding.check]), finding.text === null ? '' : ` on "${finding.text}"`),
      h('span', { class: 'story-fix' }, h('strong', {}, 'How to fix it: '), finding.fix),
    )
  }
  $('demo-note').textContent = `Sample data: a made-up ${String(analysed.deck.pageCount)}-slide lesson with planted problems, built into the page and checked live in this tab when the page opened. The walkthrough replays that check.`
}

// The walkthrough runs only while it is on screen, the tab is visible and the visitor has not paused it.
let paused = false
let onScreen = true
const active = (): boolean => !paused && onScreen && document.visibilityState === 'visible'
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
/**
 * Waits ms of time during which the walkthrough is running; paused time does not count. False as
 * soon as reduced motion is turned on, which ends the walkthrough.
 */
async function hold(ms: number): Promise<boolean> {
  let left = ms
  while (left > 0 || !active()) {
    if (reduceMotion.matches) return false
    await sleep(100)
    if (active()) left -= 100
  }
  return !reduceMotion.matches
}

async function walkthrough(): Promise<void> {
  press.classList.add('pressed')
  status.dataset.state = 'busy'
  status.textContent = `Opening ${SAMPLE}.`
  let checked: Checked
  try {
    checked = await checkSample()
  } catch (error) {
    showError(error)
    return
  }
  fillPage(checked)
  showResult(checked)
  // Under reduced motion the result is a still: nothing moves, and there is nothing to pause.
  if (reduceMotion.matches) return
  toggle.hidden = false
  replay: for (;;) {
    if (!(await hold(8000))) break
    showIdle()
    if (!(await hold(1400))) break
    press.classList.add('pressed')
    status.dataset.state = 'busy'
    for (const message of checked.messages.slice(0, -1)) {
      status.textContent = message
      if (!(await hold(500))) break replay
    }
    showResult(checked)
  }
  // Reduced motion was turned on during the walkthrough: it ends on the result, the same still a
  // visitor who had it on from the start sees.
  toggle.hidden = true
  showResult(checked)
}

toggle.addEventListener('click', () => {
  paused = !paused
  toggle.textContent = paused ? 'Play the walkthrough' : 'Pause the walkthrough'
  toggle.setAttribute('aria-pressed', String(paused))
  toggle.classList.toggle('is-paused', paused)
})
window.addEventListener('resize', lockResultHeight, { passive: true })
if (panel !== null) {
  new IntersectionObserver((entries) => {
    for (const e of entries) onScreen = e.isIntersecting
  }).observe(panel)
}

void walkthrough()

const offline = $('offline-status')
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker
    .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
    .then(() => navigator.serviceWorker.ready)
    .then(() => {
      offline.textContent = 'Ready to work offline: this page, the app and both sample decks are saved in this browser.'
    })
    .catch(() => {
      offline.textContent = 'Offline use is not available in this browser.'
    })
} else {
  offline.textContent = 'Offline use is not available here.'
}
