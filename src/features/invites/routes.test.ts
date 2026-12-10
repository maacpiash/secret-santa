// HTTP checks for the invite landing page, logged out (the path a new invitee takes).
import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { createTestParty, emailOf, inviteByEmail, sessionCookie, testDb } from '../../../tests/fixtures'

const BASE = 'http://localhost:8787'
const get = (path: string) => exports.default.fetch(new Request(`${BASE}${path}`, { redirect: 'manual' }))

describe('GET /i/:token (logged out)', () => {
  const db = testDb()

  it('shows the invite, asks to log in with the invited address, and sets the join cookie', async () => {
    const { owner, partyId } = await createTestParty(db, 'Family Christmas')
    const token = await inviteByEmail(db, owner, partyId, 'friend@example.com')
    const res = await get(`/i/${token}`)

    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const html = await res.text()
    expect(html).toContain('Family Christmas')
    expect(html).toContain('friend@example.com')
    expect(html).toContain(`/login?next=${encodeURIComponent(`/i/${token}`)}`)
    expect(res.headers.getSetCookie().some((c) => c.startsWith('join=') && c.includes('HttpOnly'))).toBe(true)
  })

  it("says so when the link doesn't work, without a cookie", async () => {
    const res = await get('/i/not-a-real-token')
    expect(res.status).toBe(404)
    expect(res.headers.getSetCookie()).toEqual([])
  })
})

describe('GET /parties/:id/invites?sent=…', () => {
  const db = testDb()

  it('only shows whole, non-negative counts no bigger than one send', async () => {
    const { owner, partyId } = await createTestParty(db)
    const cookie = await sessionCookie(emailOf(owner))
    const res = await exports.default.fetch(
      new Request(`${BASE}/parties/${partyId}/invites?sent=1e9&members=-3&pending=1.5`, { headers: { cookie } }),
    )
    const html = await res.text()
    expect(html).toContain('Sent 50 invites.')
    expect(html).not.toContain('already')
  })
})
