// HTTP checks for the share-link landing page, logged out (the path a new friend takes).
import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { createPartyWithShareLink, setPartyStatus, testDb } from '../../../tests/fixtures'

const BASE = 'http://localhost:8787'
const get = (path: string) => exports.default.fetch(new Request(`${BASE}${path}`, { redirect: 'manual' }))

describe('GET /p/:token (logged out)', () => {
  const db = testDb()

  it('shows the party, offers login and sets the join cookie', async () => {
    const { token } = await createPartyWithShareLink(db, 'Family Christmas')
    const res = await get(`/p/${token}`)

    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const html = await res.text()
    expect(html).toContain('Family Christmas')
    expect(html).toContain(`/login?next=${encodeURIComponent(`/p/${token}`)}`)
    // Plain name on http://localhost; signed, so its value isn't the bare token.
    expect(res.headers.getSetCookie().some((c) => c.startsWith('join=') && c.includes('HttpOnly'))).toBe(true)
  })

  it("says so when the link doesn't work or the party is closed, without a cookie", async () => {
    const bad = await get('/p/not-a-real-token')
    expect(bad.status).toBe(404)
    expect(bad.headers.getSetCookie()).toEqual([])

    const { partyId, token } = await createPartyWithShareLink(db)
    await setPartyStatus(db, partyId, 'locked')
    const closed = await get(`/p/${token}`)
    expect(closed.status).toBe(410)
    expect(closed.headers.getSetCookie()).toEqual([])
  })

  it('sends a logged-out POST to login, coming back to the link', async () => {
    const { token } = await createPartyWithShareLink(db)
    const res = await exports.default.fetch(
      new Request(`${BASE}/p/${token}`, { method: 'POST', headers: { Origin: BASE }, redirect: 'manual' }),
    )
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(`/login?next=${encodeURIComponent(`/p/${token}`)}`)
  })
})
