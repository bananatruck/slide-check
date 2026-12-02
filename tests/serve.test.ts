import { request } from 'node:http'
import { describe, expect, it } from 'vitest'
import { serveDist } from '../e2e/serve.ts'

function status(origin: string, path: string): Promise<number> {
  return new Promise((resolve, reject) => {
    // A raw path, so a malformed escape reaches the server as written.
    const req = request(`${origin}/`, { path }, (res) => {
      res.resume()
      resolve(res.statusCode ?? 0)
    })
    req.on('error', reject)
    req.end()
  })
}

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
})
