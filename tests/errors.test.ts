import { describe, expect, it } from 'vitest'
import { describeError, NoPagesError } from '../src/errors.ts'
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

  it('passes on the reason for anything else', () => {
    expect(describeError(new Error('Invalid page request.'))).toBe('The deck could not be checked: Invalid page request.')
    expect(describeError('odd')).toBe('The deck could not be checked: odd')
  })
})
