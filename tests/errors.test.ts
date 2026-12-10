import { describe, expect, it } from 'vitest'
import { describeError, MAX_FILE_BYTES, NoPagesError, tooLarge, unreadableFile } from '../src/errors.ts'
import { extractDeck } from '../src/extract.ts'
import { openPdf } from './helpers/node-pdf.ts'

const ZERO_PAGES = '%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n'

function named(name: string, message = 'x'): Error {
  const error = new Error(message)
  error.name = name
  return error
}

describe('messages for files that cannot be checked', () => {
  it('refuses a PDF with no pages instead of reporting a clean deck', async () => {
    const { doc, close } = await openPdf(new TextEncoder().encode(ZERO_PAGES))
    await expect(extractDeck(doc)).rejects.toBeInstanceOf(NoPagesError)
    await close()
  })

  it('says what to do for each kind of file pdf.js cannot read', () => {
    expect(describeError(new NoPagesError())).toBe('This PDF has no pages, so there is nothing to check. Export the slides to PDF again.')
    expect(describeError(named('PasswordException'))).toMatch(/^This PDF is protected by a password/)
    expect(describeError(named('InvalidPDFException', 'The PDF file is empty, i.e. its size is zero bytes.'))).toMatch(/^This file could not be read as a PDF/)
  })

  it('names a file the browser could not read and says to choose it again', () => {
    expect(unreadableFile('week 3.pdf')).toBe('week 3.pdf could not be read from this device. It may have been moved, renamed or changed after it was chosen, or the browser may not be allowed to read it. Choose the file again.')
  })

  it('passes on the reason for anything else', () => {
    expect(describeError(new Error('Invalid page request.'))).toBe('The deck could not be checked: Invalid page request.')
    expect(describeError('odd')).toBe('The deck could not be checked: odd')
  })
})

describe('the file size limit', () => {
  it('turns away a file over the stated limit before it is read into memory, saying its size and what to do', () => {
    expect(MAX_FILE_BYTES).toBe(200 * 1024 * 1024)
    expect(tooLarge(MAX_FILE_BYTES)).toBeNull()
    expect(tooLarge(5 * 1024 * 1024)).toBeNull()
    expect(tooLarge(MAX_FILE_BYTES + 1)).toBe('This file is 200.0 MB, larger than the 200 MB this page can check: the whole file has to be held in this tab\'s memory. Export the slides again with pictures compressed, or split the deck into parts, and check each part.')
    expect(tooLarge(650 * 1024 * 1024)).toMatch(/^This file is 650\.0 MB,/)
  })
})
