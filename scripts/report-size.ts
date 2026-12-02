// Prints the size of the built site: what the first visit saves for offline use, and the two
// scripts a phone has to parse. Usage: pnpm build && pnpm size

import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const dist = join(import.meta.dirname, '..', 'dist')
const sw = join(dist, 'sw.js')
if (!existsSync(sw)) {
  console.error('dist/sw.js is missing: run pnpm build first.')
  process.exit(1)
}
const match = /const PRECACHE = (\[.*\])/.exec(readFileSync(sw, 'utf8'))
const precache = JSON.parse(match?.[1] ?? '[]') as string[]
const kb = (bytes: number): string => `${(bytes / 1000).toFixed(1)} kB`

let raw = 0
let gzip = 0
const rows: [string, number, number][] = []
// The site root and index.html are the same file.
const files = new Set(precache.map((url) => join(dist, url.replace(/^\/slide-check\//, '') || 'index.html')))
for (const file of files) {
  if (!existsSync(file) || statSync(file).isDirectory()) continue
  const body = readFileSync(file)
  const zipped = gzipSync(body, { level: 9 }).length
  raw += body.length
  gzip += zipped
  if (/\.(m?js|css)$/.test(file)) rows.push([file.slice(dist.length + 1), body.length, zipped])
}
for (const [name, size, zipped] of rows) console.log(`${name}: ${kb(size)} (${kb(zipped)} gzipped)`)
console.log(`Saved for offline use on the first visit: ${String(files.size)} files, ${kb(raw)} (${kb(gzip)} if every file is sent gzipped)`)
