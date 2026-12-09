// The Content-Security-Policy on every kind of response, and the pages it has to allow: they must
// have no inline scripts or styles, or the browser would block them.
import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { addMember, createPartyWithShareLink, emailOf, sessionCookie, testDb } from '../../tests/fixtures'

const BASE = 'http://localhost:8787'
const CSP =
  "default-src 'none'; script-src 'none'; style-src 'self'; form-action 'self' https://accounts.google.com; " +
  "base-uri 'none'; frame-ancestors 'none'"

function request(path: string, opts: { cookie?: string; form?: Record<string, string> } = {}) {
  const headers = new Headers({ origin: BASE })
  if (opts.cookie) headers.set('cookie', opts.cookie)
  const body = opts.form ? new URLSearchParams(opts.form) : undefined
  if (body) headers.set('content-type', 'application/x-www-form-urlencoded')
  return exports.default.fetch(new Request(`${BASE}${path}`, { method: body ? 'POST' : 'GET', headers, body, redirect: 'manual' }))
}

describe('Content-Security-Policy', () => {
  const db = testDb()

  it('is on pages, error pages, redirects and 404s', async () => {
    const responses = [
      await request('/login'),
      await request('/login', { form: { email: 'not an email' } }),
      await request('/parties'), // redirect to /login
      await request('/no-such-page'),
      await request('/api/auth/get-session'),
    ]
    expect(responses.map((r) => r.status)).toEqual([200, 400, 302, 404, 404])
    for (const res of responses) expect(res.headers.get('content-security-policy')).toBe(CSP)
  })

  it('allows everything the pages use: no inline scripts or styles, and the stylesheet from this site', async () => {
    const { owner, partyId, token } = await createPartyWithShareLink(db)
    const guest = await addMember(db, partyId)
    const ownerCookie = await sessionCookie(emailOf(owner))
    const guestCookie = await sessionCookie(emailOf(guest))
    const pages = [
      ['/login'],
      [`/p/${token}`],
      ['/', ownerCookie],
      [`/parties/${partyId}`, ownerCookie],
      [`/parties/${partyId}/edit`, ownerCookie],
      [`/parties/${partyId}/invites`, ownerCookie],
      [`/parties/${partyId}`, guestCookie],
      [`/parties/${partyId}/leave`, guestCookie],
      ['/account', ownerCookie],
      ['/account/delete', ownerCookie],
    ] as const

    for (const [path, cookie] of pages) {
      const res = await request(path, { cookie })
      expect(res.status, path).toBe(200)
      const html = await res.text()
      expect(html, path).toContain('<link rel="stylesheet" href="/styles.css"/>')
      expect(html, path).not.toMatch(/<script|<style|\sstyle=|\son[a-z]+=/i)
    }
  })
})
