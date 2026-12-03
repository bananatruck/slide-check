// Building blocks of the results view, shared by the app and the live product on the landing page.

import { CHECK_NAMES, type Finding } from './checks.ts'
import { hex } from './contrast.ts'

type Child = Node | string | null | false
type Attrs = Record<string, string | boolean | undefined>

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue
    if (name === 'class') el.className = String(value)
    else el.setAttribute(name, value === true ? '' : value)
  }
  for (const child of children) {
    if (child === null || child === false) continue
    el.append(child)
  }
  return el
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${String(n)} ${n === 1 ? one : many}`
}

function swatch(label: string, colour: string): HTMLElement {
  return h('span', { class: 'swatch-pair' }, h('span', { class: 'swatch', style: `background:${colour}`, 'aria-hidden': 'true' }), `${label} ${colour}`)
}

export function renderFinding(finding: Finding, index: number): HTMLLIElement {
  return h(
    'li',
    { class: 'finding', value: String(index + 1) },
    h(
      'p',
      { class: 'finding-title' },
      // The value repeats the Measured line below, so it is shown, not read out twice.
      h('span', { class: 'tag-pair' }, h('span', { class: 'num' }, h('span', { class: 'visually-hidden' }, 'Finding '), String(index + 1)), h('span', { class: 'mark', 'aria-hidden': 'true' }, finding.mark)),
      h('strong', {}, CHECK_NAMES[finding.check]),
      finding.estimate && h('span', { class: 'tag' }, 'Estimate'),
    ),
    finding.text !== null && h('p', { class: 'quote' }, `"${finding.text}"`),
    h('p', { class: 'measured' }, h('span', { class: 'label' }, 'Measured: '), finding.measured),
    finding.colours !== undefined && h('p', { class: 'swatches' }, swatch('Text', hex(finding.colours.text)), swatch('Background', hex(finding.colours.background))),
    h('p', { class: 'detail' }, finding.detail),
    h('p', { class: 'fix' }, h('span', { class: 'label' }, 'How to fix it: '), finding.fix),
  )
}
