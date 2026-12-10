// Every form is small, so a big body is refused before anything parses it (src/index.tsx).
import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'

const BASE = 'http://localhost:8787'
const post = (body: string) =>
  exports.default.fetch(
    new Request(`${BASE}/login`, {
      method: 'POST',
      headers: { origin: BASE, 'content-type': 'application/x-www-form-urlencoded' },
      body,
      redirect: 'manual',
    }),
  )

describe('request body limit', () => {
  it('refuses a form body over 64 KB', async () => {
    const res = await post(`email=${'a'.repeat(64 * 1024)}`)
    expect(res.status).toBe(413)
    expect(await res.text()).toContain('too big')
  })

  it('lets an ordinary form through', async () => {
    const res = await post('email=not-an-address')
    expect(res.status).toBe(400) // reached the route: "Enter a valid email address."
  })
})
