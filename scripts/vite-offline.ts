// Vite plugin: serves pdf.js's font, colour profile, CMap and WebAssembly files from this site,
// and writes a service worker that saves the app for offline use.

import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { Plugin } from 'vite'

const PDFJS = join(import.meta.dirname, '..', 'node_modules', 'pdfjs-dist')

/** pdf.js support files served under pdfjs/, as [served path, file on disk]. */
export function pdfjsAssets(): [string, string][] {
  const out: [string, string][] = []
  for (const dir of ['standard_fonts', 'iccs', 'cmaps', 'wasm']) {
    for (const name of readdirSync(join(PDFJS, dir)).sort()) {
      // The JavaScript evaluator and the no-WebAssembly fallbacks are never used here.
      const lower = name.toLowerCase()
      if (dir === 'wasm' && (lower.includes('quickjs') || lower.includes('nowasm'))) continue
      out.push([`pdfjs/${dir}/${name}`, join(PDFJS, dir, name)])
    }
  }
  return out
}

function listFiles(root: string): string[] {
  if (!existsSync(root)) return []
  const out: string[] = []
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) walk(path)
      else out.push(relative(root, path).split('\\').join('/'))
    }
  }
  walk(root)
  return out
}

/** The service worker source. CMaps are cached when first used rather than up front; they are large and only needed for some fonts. */
export function serviceWorkerSource(cacheName: string, scope: string, precache: readonly string[]): string {
  return `// Generated at build time by scripts/vite-offline.ts.
const CACHE = ${JSON.stringify(cacheName)}
const SCOPE = ${JSON.stringify(scope)}
const PRECACHE = ${JSON.stringify(precache)}
const NAVIGATION_TIMEOUT_MS = 4000

// No skipWaiting: a new version waits until no open page uses the old one. Taking over at once
// would delete the old version's files, such as its pdf.js worker, from under a page still open.
// The page itself is always fetched from the network first, so a new deploy is seen on the next load.
// Files are saved with cache: 'reload', straight from the server: a copy from the browser's HTTP cache
// could be an older index.html that names files this version does not save.
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' })))))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('slide-check-') && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE)) return
  if (request.mode === 'navigate') {
    // Network first for the page itself, so updates arrive; the saved copy when offline, or when the
    // network has not answered in a few seconds, as on a weak phone signal.
    // Each page has its own saved copy (the landing page at the root, the app under app/); a path
    // that is not saved falls back to the root page.
    const path = url.pathname
    const own = path.endsWith('/') ? path + 'index.html' : path.endsWith('.html') ? path : path + '/index.html'
    const saved = () => caches.match(own).then((hit) => hit || caches.match(SCOPE + 'index.html'))
    const network = fetch(request)
    const offline = network.catch(() => saved().then((hit) => hit || Response.error()))
    const slow = new Promise((resolve) => setTimeout(resolve, NAVIGATION_TIMEOUT_MS)).then(saved).then((hit) => hit || offline)
    event.respondWith(Promise.race([offline, slow]))
    return
  }
  event.respondWith(
    caches.match(request).then((hit) => hit || fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone()
        caches.open(CACHE).then((cache) => cache.put(request, copy))
      }
      return response
    })),
  )
})
`
}

export function offline(): Plugin {
  let base = '/'
  let publicDir = ''
  return {
    name: 'slide-check-offline',
    enforce: 'post',
    configResolved(config) {
      base = config.base
      publicDir = config.publicDir
    },
    configureServer(server) {
      const served = new Map(pdfjsAssets().map(([path, file]) => [`${base}${path}`, file]))
      server.middlewares.use((req, res, next) => {
        const file = served.get((req.url ?? '').split('?')[0] ?? '')
        if (file === undefined) {
          next()
          return
        }
        res.setHeader('Content-Type', file.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream')
        res.end(readFileSync(file))
      })
    },
    generateBundle(_options, bundle) {
      const hash = createHash('sha256')
      for (const [path, file] of pdfjsAssets()) {
        const source = readFileSync(file)
        this.emitFile({ type: 'asset', fileName: path, source })
        hash.update(path).update(source)
      }
      // The page's typefaces are shipped under the SIL Open Font License, which travels with the font files.
      for (const font of ['dm-sans', 'jetbrains-mono']) {
        this.emitFile({ type: 'asset', fileName: `assets/LICENSE-${font}.txt`, source: readFileSync(join(import.meta.dirname, '..', 'node_modules', '@fontsource', font, 'LICENSE')) })
      }
      const precache = new Set<string>([base])
      for (const [fileName, output] of Object.entries(bundle).sort(([a], [b]) => a.localeCompare(b))) {
        hash.update(fileName).update(output.type === 'chunk' ? output.code : output.source)
        if (fileName.endsWith('.map')) continue
        precache.add(`${base}${fileName}`)
      }
      for (const [path] of pdfjsAssets()) if (!path.startsWith('pdfjs/cmaps/')) precache.add(`${base}${path}`)
      // Crawler and social preview files are not needed to run the app offline.
      const skipOffline = new Set(['robots.txt', 'sitemap.xml', 'og-image.png'])
      for (const file of listFiles(publicDir)) {
        if (skipOffline.has(file)) continue
        precache.add(`${base}${file}`)
        hash.update(file).update(readFileSync(join(publicDir, file)))
      }
      const cacheName = `slide-check-${hash.digest('hex').slice(0, 16)}`
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: serviceWorkerSource(cacheName, base, [...precache]) })
    },
  }
}
