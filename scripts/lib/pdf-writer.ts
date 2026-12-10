// A small writer for synthetic slide decks as PDF.
// It supports exactly what the sample decks need: text in the two standard Helvetica faces,
// filled rectangles, RGB raster images, and, for tagged decks, a structure tree with
// headings, paragraphs, figures with alt text and artifacts.
// Output is deterministic: the same deck always gives the same bytes with the same zlib build. Other
// zlib builds can compress the pictures to different bytes of the same content.

import { deflateSync } from 'node:zlib'

export type Rgb = readonly [number, number, number]

export interface Raster {
  readonly width: number
  readonly height: number
  /** width * height * 3 bytes, row by row from the top. */
  readonly rgb: Uint8Array
}

export interface TextRun {
  readonly kind: 'text'
  readonly text: string
  /** Left edge of the baseline, in points from the left of the page. */
  readonly x: number
  /** Baseline, in points from the top of the page. */
  readonly top: number
  readonly size: number
  readonly bold?: boolean
  readonly color: Rgb
  /** Structure role in a tagged deck. */
  readonly role?: 'H1' | 'P'
}

export interface Box {
  readonly kind: 'rect'
  readonly x: number
  readonly top: number
  readonly w: number
  readonly h: number
  readonly color: Rgb
}

export interface Picture {
  readonly kind: 'image'
  readonly x: number
  readonly top: number
  readonly w: number
  readonly h: number
  readonly raster: Raster
  /** Text alternative, written as /Alt on a Figure in a tagged deck. */
  readonly alt?: string
  /** Marked as decoration (an Artifact) in a tagged deck. */
  readonly decorative?: boolean
}

export type SlideItem = TextRun | Box | Picture

export interface Slide {
  /** Items in the order they are written to the content stream. */
  readonly items: readonly SlideItem[]
}

export interface Deck {
  readonly width: number
  readonly height: number
  readonly title?: string
  readonly lang?: string
  readonly tagged: boolean
  readonly slides: readonly Slide[]
}

const WIN_ANSI_SAFE = /^[\x20-\x7e]*$/

/** Escapes a string for a PDF literal string. Only printable ASCII is accepted. */
export function pdfString(text: string): string {
  if (!WIN_ANSI_SAFE.test(text)) throw new Error(`Only printable ASCII is supported in sample text: ${JSON.stringify(text)}`)
  return `(${text.replace(/[\\()]/g, (c) => `\\${c}`)})`
}

function num(n: number): string {
  const rounded = Math.round(n * 1000) / 1000
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

function colour(c: Rgb, op: 'rg' | 'RG'): string {
  return `${num(c[0] / 255)} ${num(c[1] / 255)} ${num(c[2] / 255)} ${op}`
}

interface PdfObject {
  readonly dict: string
  readonly stream?: Uint8Array
}

/** Builds the PDF file for a deck. */
export function writeDeck(deck: Deck): Uint8Array {
  const objects: (PdfObject | undefined)[] = []
  const reserve = (): number => {
    objects.push(undefined)
    return objects.length
  }
  const set = (id: number, obj: PdfObject): void => {
    objects[id - 1] = obj
  }
  const add = (obj: PdfObject): number => {
    const id = reserve()
    set(id, obj)
    return id
  }

  const catalogId = reserve()
  const pagesId = reserve()
  const fontRegular = add({ dict: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>' })
  const fontBold = add({ dict: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>' })
  const structRootId = deck.tagged ? reserve() : 0
  const documentElemId = deck.tagged ? reserve() : 0

  const pageIds: number[] = []
  const documentKids: number[] = []
  const parentTreeEntries: string[] = []

  deck.slides.forEach((slide, pageIndex) => {
    const pageId = reserve()
    pageIds.push(pageId)
    const ops: string[] = []
    const xobjects: string[] = []
    const mcidElems: number[] = []
    let imageCount = 0

    const beginTagged = (role: string, alt?: string): void => {
      const mcid = mcidElems.length
      const altPart = alt === undefined ? '' : ` /Alt ${pdfString(alt)}`
      const elemId = add({ dict: `<< /Type /StructElem /S /${role} /P ${String(documentElemId)} 0 R /Pg ${String(pageId)} 0 R /K ${String(mcid)}${altPart} >>` })
      mcidElems.push(elemId)
      documentKids.push(elemId)
      ops.push(`/${role} << /MCID ${String(mcid)} >> BDC`)
    }

    for (const item of slide.items) {
      if (item.kind === 'text') {
        if (deck.tagged) beginTagged(item.role ?? 'P')
        const y = deck.height - item.top
        ops.push(`BT /${item.bold === true ? 'F2' : 'F1'} ${num(item.size)} Tf ${colour(item.color, 'rg')} ${num(item.x)} ${num(y)} Td ${pdfString(item.text)} Tj ET`)
        if (deck.tagged) ops.push('EMC')
      } else if (item.kind === 'rect') {
        if (deck.tagged) ops.push('/Artifact BMC')
        ops.push(`${colour(item.color, 'rg')} ${num(item.x)} ${num(deck.height - item.top - item.h)} ${num(item.w)} ${num(item.h)} re f`)
        if (deck.tagged) ops.push('EMC')
      } else {
        imageCount += 1
        const name = `Im${String(imageCount)}`
        const imageId = add({
          dict: `<< /Type /XObject /Subtype /Image /Width ${String(item.raster.width)} /Height ${String(item.raster.height)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`,
          stream: deflateSync(item.raster.rgb, { level: 9 }),
        })
        xobjects.push(`/${name} ${String(imageId)} 0 R`)
        if (deck.tagged) {
          if (item.decorative === true) ops.push('/Artifact BMC')
          else beginTagged('Figure', item.alt)
        }
        ops.push(`q ${num(item.w)} 0 0 ${num(item.h)} ${num(item.x)} ${num(deck.height - item.top - item.h)} cm /${name} Do Q`)
        if (deck.tagged) ops.push('EMC')
      }
    }

    const content = new TextEncoder().encode(ops.join('\n') + '\n')
    const contentId = add({ dict: '<<', stream: content })
    const xobjectPart = xobjects.length > 0 ? ` /XObject << ${xobjects.join(' ')} >>` : ''
    const structPart = deck.tagged ? ` /StructParents ${String(pageIndex)}` : ''
    set(pageId, {
      dict:
        `<< /Type /Page /Parent ${String(pagesId)} 0 R /MediaBox [0 0 ${num(deck.width)} ${num(deck.height)}]` +
        ` /Resources << /Font << /F1 ${String(fontRegular)} 0 R /F2 ${String(fontBold)} 0 R >>${xobjectPart} >>` +
        ` /Contents ${String(contentId)} 0 R${structPart}${deck.tagged ? ' /Tabs /S' : ''} >>`,
    })
    if (deck.tagged) parentTreeEntries.push(`${String(pageIndex)} [${mcidElems.map((e) => `${String(e)} 0 R`).join(' ')}]`)
  })

  set(pagesId, { dict: `<< /Type /Pages /Kids [${pageIds.map((p) => `${String(p)} 0 R`).join(' ')}] /Count ${String(pageIds.length)} >>` })

  let catalog = `<< /Type /Catalog /Pages ${String(pagesId)} 0 R`
  if (deck.lang !== undefined) catalog += ` /Lang ${pdfString(deck.lang)}`
  if (deck.title !== undefined) catalog += ' /ViewerPreferences << /DisplayDocTitle true >>'
  if (deck.tagged) {
    catalog += ` /MarkInfo << /Marked true >> /StructTreeRoot ${String(structRootId)} 0 R`
    const parentTreeId = add({ dict: `<< /Nums [${parentTreeEntries.join(' ')}] >>` })
    set(structRootId, { dict: `<< /Type /StructTreeRoot /K [${String(documentElemId)} 0 R] /ParentTree ${String(parentTreeId)} 0 R /ParentTreeNextKey ${String(deck.slides.length)} >>` })
    set(documentElemId, { dict: `<< /Type /StructElem /S /Document /P ${String(structRootId)} 0 R /K [${documentKids.map((k) => `${String(k)} 0 R`).join(' ')}] >>` })
  }
  set(catalogId, { dict: `${catalog} >>` })
  const infoId = add({ dict: deck.title === undefined ? '<< /Producer (Slide Check sample generator) >>' : `<< /Title ${pdfString(deck.title)} /Producer (Slide Check sample generator) >>` })

  const encoder = new TextEncoder()
  const chunks: Uint8Array[] = []
  let length = 0
  const push = (part: string | Uint8Array): void => {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part
    chunks.push(bytes)
    length += bytes.length
  }
  push('%PDF-1.7\n')
  const offsets: number[] = []
  objects.forEach((obj, index) => {
    if (obj === undefined) throw new Error(`PDF object ${String(index + 1)} was reserved but never written`)
    offsets.push(length)
    push(`${String(index + 1)} 0 obj\n`)
    if (obj.stream === undefined) {
      push(`${obj.dict}\nendobj\n`)
    } else {
      // A stream's dictionary is written open, and closed here after its length.
      push(`${obj.dict} /Length ${String(obj.stream.length)} >>\nstream\n`)
      push(obj.stream)
      push('\nendstream\nendobj\n')
    }
  })
  const xrefOffset = length
  push(`xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n`)
  for (const offset of offsets) push(`${String(offset).padStart(10, '0')} 00000 n \n`)
  push(`trailer\n<< /Size ${String(objects.length + 1)} /Root ${String(catalogId)} 0 R /Info ${String(infoId)} 0 R >>\nstartxref\n${String(xrefOffset)}\n%%EOF\n`)

  const out = new Uint8Array(length)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.length
  }
  return out
}
