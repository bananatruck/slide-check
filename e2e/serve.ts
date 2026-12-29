// A static server for dist/ under /slide-check/, as GitHub Pages serves it.

import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, normalize } from 'node:path'

const DIST = join(import.meta.dirname, '..', 'dist')
const BASE = '/slide-check/'
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.pdf': 'application/pdf',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
}

export async function serveDist(port = 0, dist = DIST): Promise<{ origin: string; close: () => Promise<void> }> {
  const server = createServer((req, res) => {
    let path: string
    try {
      path = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/')
    } catch {
      // A malformed escape such as %E0%A4%A would otherwise throw out of the callback and stop the server.
      res.writeHead(400).end()
      return
    }
    if (!path.startsWith(BASE)) {
      res.writeHead(404).end()
      return
    }
    const relative = normalize(path.slice(BASE.length) || 'index.html')
    if (relative.startsWith('..')) {
      res.writeHead(403).end()
      return
    }
    // A folder is served as its index.html, so its type is that of the file sent, not of the path asked for.
    const file = relative.endsWith('/') ? `${relative}index.html` : relative
    readFile(join(dist, file))
      .then((body) => {
        res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body)
      })
      .catch(() => {
        res.writeHead(404).end()
      })
  })
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))
  const { port: actual } = server.address() as AddressInfo
  return {
    origin: `http://127.0.0.1:${String(actual)}`,
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          resolve()
        })
      }),
  }
}
