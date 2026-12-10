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

/**
 * A message for a chosen or dropped file the browser could not read into memory, as when it was
 * moved, renamed or changed on disk after it was chosen. The file never reached pdf.js.
 */
export function unreadableFile(fileName: string): string {
  return `${fileName} could not be read from this device. It may have been moved, renamed or changed after it was chosen, or the browser may not be allowed to read it. Choose the file again.`
}

/**
 * Largest file checked. pdf.js needs the whole file in memory, and the page holds a copy while it
 * reads it, so a file much larger than this can stall or crash a tab, especially on a phone.
 */
export const MAX_FILE_BYTES = 200 * 1024 * 1024

/** A message for a file over the limit, or null when the file may be read. */
export function tooLarge(bytes: number): string | null {
  if (bytes <= MAX_FILE_BYTES) return null
  const mb = (bytes / (1024 * 1024)).toFixed(1)
  return `This file is ${mb} MB, larger than the ${String(MAX_FILE_BYTES / (1024 * 1024))} MB this page can check: the whole file has to be held in this tab's memory. Export the slides again with pictures compressed, or split the deck into parts, and check each part.`
}
