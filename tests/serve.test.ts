import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { serveDist } from '../e2e/serve.ts'

function get(origin: string, path: string): Promise<{ status: number; type: string }> {
  return new Promise((resolve, reject) => {
    // A raw path, so a malformed escape reaches the server as written.
    const req = request(`${origin}/`, { path }, (res) => {
      res.resume()
      resolve({ status: res.statusCode ?? 0, type: res.headers['content-type'] ?? '' })
    })
    req.on('error', reject)
    req.end()
  })
}

const status = async (origin: string, path: string): Promise<number> => (await get(origin, path)).status

describe('the static server used by the browser test', () => {
  it('answers a malformed escape with 400 and keeps serving', async () => {
    const server = await serveDist()
    try {
      expect(await status(server.origin, '/slide-check/%E0%A4%A')).toBe(400)
      expect(await status(server.origin, '/slide-check/..%2f..%2fpackage.json')).toBe(403)
      expect(await status(server.origin, '/elsewhere/')).toBe(404)
    } finally {
      await server.close()
    }
  })

  it('serves the page in a folder, such as app/, as a web page', async () => {
    const dist = mkdtempSync(join(tmpdir(), 'slide-check-dist-'))
    mkdirSync(join(dist, 'app'))
    writeFileSync(join(dist, 'index.html'), '<!DOCTYPE html><title>root</title>')
    writeFileSync(join(dist, 'app', 'index.html'), '<!DOCTYPE html><title>app</title>')
    const server = await serveDist(0, dist)
    try {
      expect(await get(server.origin, '/slide-check/')).toEqual({ status: 200, type: 'text/html; charset=utf-8' })
      expect(await get(server.origin, '/slide-check/app/')).toEqual({ status: 200, type: 'text/html; charset=utf-8' })
    } finally {
      await server.close()
    }
  })
})
