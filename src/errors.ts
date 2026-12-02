// Messages for files that cannot be checked, in words that say what to do next.

/** A PDF that opens but has no pages: reporting it as a deck with no findings would be false. */
export class NoPagesError extends Error {
  constructor() {
    super('The PDF has no pages.')
    this.name = 'NoPagesError'
  }
}

export function describeError(error: unknown): string {
  const name = error instanceof Error ? error.name : ''
  if (name === 'NoPagesError') return 'This PDF has no pages, so there is nothing to check. Export the slides to PDF again.'
  if (name === 'PasswordException') return 'This PDF is protected by a password, so it cannot be checked here. Open it in your PDF reader, save a copy without the password, and try that copy.'
  if (name === 'InvalidPDFException') return 'This file could not be read as a PDF. Check that it is a PDF and not, for example, a PowerPoint file renamed to .pdf.'
  return `The deck could not be checked: ${error instanceof Error ? error.message : String(error)}`
}
