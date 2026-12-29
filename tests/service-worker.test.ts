// Runs the generated service worker against small fakes of the browser's cache and fetch.

import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { serviceWorkerSource } from '../scripts/vite-offline.ts'

type Handler = (event: Record<string, unknown>) => void

function load(cacheName: string, initial: Record<string, Map<string, string>>, precache: readonly string[] = ['/slide-check/', '/slide-check/index.html']) {
  const handlers = new Map<string, Handler>()
  const stores = new Map(Object.entries(initial))
  let skipped = false
  let claimed = false
  let online = true
  let hanging = false
  const timers: number[] = []
  const precacheModes: (string | undefined)[] = []
  const self = {
    location: { origin: 'https://example.test' },
    addEventListener: (type: string, handler: Handler) => handlers.set(type, handler),
    skipWaiting: () => {
      skipped = true
      return Promise.resolve()
    },
    clients: { claim: () => { claimed = true; return Promise.resolve() } },
  }
  const store = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map())
    return stores.get(name) as Map<string, string>
  }
  const caches = {
    open: (name: string) => Promise.resolve({
      addAll: (requests: (string | { url: string; cache?: string })[]) => {
        for (const r of requests) {
          const u = typeof r === 'string' ? r : r.url
          precacheModes.push(typeof r === 'string' ? undefined : r.cache)
          store(name).set(u, `fresh ${u}`)
        }
        return Promise.resolve()
      },
      put: (req: { url: string }, res: { body: string }) => { store(name).set(new URL(req.url).pathname, res.body); return Promise.resolve() },
    }),
    keys: () => Promise.resolve([...stores.keys()]),
    delete: (name: string) => Promise.resolve(stores.delete(name)),
    match: (req: string | { url: string }) => {
      const path = typeof req === 'string' ? req : new URL(req.url).pathname
      for (const s of stores.values()) if (s.has(path)) return Promise.resolve({ body: s.get(path) })
      return Promise.resolve(undefined)
    },
  }
  const fetch = (req: { url: string }) => (hanging ? new Promise(() => undefined) : online ? Promise.resolve({ ok: true, body: `network ${new URL(req.url).pathname}`, clone() { return this } }) : Promise.reject(new TypeError('offline')))
  const Response = { error: () => ({ body: 'error' }) }
  class Request {
    readonly url: string
    readonly cache: string | undefined
    constructor(url: string, init?: { cache?: string }) {
      this.url = url
      this.cache = init?.cache
    }
  }
  runInNewContext(serviceWorkerSource(cacheName, '/slide-check/', precache), { self, caches, fetch, Response, Request, URL, Promise, setTimeout: (fn: () => void, ms: number) => { timers.push(ms); if (hanging) fn() } })
  const fire = async (type: string, event: Record<string, unknown> = {}): Promise<unknown> => {
    let pending: Promise<unknown> = Promise.resolve()
    let response: Promise<unknown> | undefined
    handlers.get(type)?.({ ...event, waitUntil: (p: Promise<unknown>) => { pending = p }, respondWith: (p: Promise<unknown>) => { response = p } })
    await pending
    return response === undefined ? undefined : await response
  }
  return { fire, stores, timers, setOnline: (on: boolean) => { online = on }, setHanging: (on: boolean) => { hanging = on }, state: () => ({ skipped, claimed }), precacheModes }
}

describe('the generated service worker', () => {
  it('waits for open pages to close before replacing an older version, so their saved files stay', async () => {
    const sw = load('slide-check-new', { 'slide-check-old': new Map([['/slide-check/assets/pdf.worker-old.mjs', 'old worker']]) })
    await sw.fire('install')
    expect(sw.state().skipped).toBe(false)
    expect(sw.stores.get('slide-check-old')?.has('/slide-check/assets/pdf.worker-old.mjs')).toBe(true)
    // Activation happens only when no page uses the old version; then the old files go.
    await sw.fire('activate')
    expect(sw.state().claimed).toBe(true)
    expect([...sw.stores.keys()]).toEqual(['slide-check-new'])
  })

  it('saves a new version from the server, not from the browser HTTP cache, so the saved page and its files match', async () => {
    // GitHub Pages lets browsers keep files for ten minutes; a saved index.html from the HTTP cache
    // could name the old version's files, which are deleted when the new version takes over.
    const sw = load('slide-check-new', {})
    await sw.fire('install')
    expect(sw.precacheModes).toEqual(['reload', 'reload'])
  })

  it('loads the page from the network when online and from the saved copy when offline', async () => {
    const sw = load('slide-check-a', {})
    await sw.fire('install')
    const page = { method: 'GET', mode: 'navigate', url: 'https://example.test/slide-check/' }
    expect(await sw.fire('fetch', { request: page })).toMatchObject({ body: 'network /slide-check/' })
    sw.setOnline(false)
    expect(await sw.fire('fetch', { request: page })).toMatchObject({ body: 'fresh /slide-check/index.html' })
  })

  it('falls back to the saved page when the network hangs, as on a weak phone signal', async () => {
    const sw = load('slide-check-a', {})
    await sw.fire('install')
    sw.setHanging(true)
    const page = { method: 'GET', mode: 'navigate', url: 'https://example.test/slide-check/' }
    expect(await sw.fire('fetch', { request: page })).toMatchObject({ body: 'fresh /slide-check/index.html' })
    expect(sw.timers).toEqual([4000])
  })

  it('opens the app and privacy pages from their own saved copies when offline, not the landing page at the root', async () => {
    const sw = load('slide-check-a', {}, ['/slide-check/', '/slide-check/index.html', '/slide-check/app/index.html', '/slide-check/privacy/index.html'])
    await sw.fire('install')
    sw.setOnline(false)
    for (const path of ['/slide-check/app/', '/slide-check/app/index.html', '/slide-check/app']) {
      const page = { method: 'GET', mode: 'navigate', url: `https://example.test${path}` }
      expect(await sw.fire('fetch', { request: page })).toMatchObject({ body: 'fresh /slide-check/app/index.html' })
    }
    for (const path of ['/slide-check/privacy/', '/slide-check/privacy/index.html', '/slide-check/privacy']) {
      const page = { method: 'GET', mode: 'navigate', url: `https://example.test${path}` }
      expect(await sw.fire('fetch', { request: page })).toMatchObject({ body: 'fresh /slide-check/privacy/index.html' })
    }
    const root = { method: 'GET', mode: 'navigate', url: 'https://example.test/slide-check/' }
    expect(await sw.fire('fetch', { request: root })).toMatchObject({ body: 'fresh /slide-check/index.html' })
  })
})
