// The account page and linking Google, over HTTP with real Better Auth sessions.
// Google itself is faked at the fetch level (token endpoint + signing keys), so the whole
// link-then-sign-in round trip runs through Better Auth's real callback.
import { exports } from 'cloudflare:workers'
import { and, eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addMember, createPartyWithShareLink, createTestParty, createUser, emailOf, sessionCookie, testDb } from '../../../tests/fixtures'
import { account, session, user } from '../../infrastructure/data/auth-schema'
import { parties, partyMembers } from '../../infrastructure/data/schema'
import { emailFromIdToken } from './google-account'

const BASE = 'http://localhost:8787'
const CLIENT_ID = 'test-google-client-id' // vitest.config.ts

function request(path: string, opts: { method?: string; cookie?: string; form?: Record<string, string> } = {}) {
  const headers = new Headers({ origin: BASE })
  if (opts.cookie) headers.set('cookie', opts.cookie)
  const body = opts.form ? new URLSearchParams(opts.form) : undefined
  if (body) headers.set('content-type', 'application/x-www-form-urlencoded')
  const method = opts.method ?? (body ? 'POST' : 'GET')
  return exports.default.fetch(new Request(`${BASE}${path}`, { method, headers, body, redirect: 'manual' }))
}

const cookiesFrom = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0])
const joinCookies = (...parts: (string | string[])[]) => parts.flat().filter(Boolean).join('; ')

// ─── A fake Google ──────────────────────────────────────────────────────────

const b64url = (bytes: Uint8Array | string) =>
  btoa(typeof bytes === 'string' ? bytes : String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

async function fakeGoogle(profile: { sub: string; email: string; email_verified?: boolean }) {
  const keys = (await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair
  const jwk = { ...((await crypto.subtle.exportKey('jwk', keys.publicKey)) as JsonWebKey), kid: 'test-key', alg: 'RS256', use: 'sig' }
  let nonce: string | undefined

  const idToken = async () => {
    const now = Math.floor(Date.now() / 1000)
    const header = b64url(JSON.stringify({ alg: 'RS256', kid: 'test-key', typ: 'JWT' }))
    const claims = { iss: 'https://accounts.google.com', aud: CLIENT_ID, iat: now, exp: now + 3600, email_verified: true, name: 'Google Name', nonce, ...profile }
    const body = `${header}.${b64url(JSON.stringify(claims))}`
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(body))
    return `${body}.${b64url(new Uint8Array(sig))}`
  }

  const realFetch = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      return Response.json({ access_token: 'access', token_type: 'Bearer', expires_in: 3600, scope: 'openid email profile', id_token: await idToken() })
    }
    if (url.startsWith('https://www.googleapis.com/oauth2/v3/certs')) return Response.json({ keys: [jwk] })
    return realFetch(input, init)
  })

  /** Follows a redirect to Google and "comes back" to our callback, the way a browser would. */
  return async function returnFromGoogle(toGoogle: Response, cookie: string) {
    const url = new URL(toGoogle.headers.get('location')!)
    expect(url.origin).toBe('https://accounts.google.com')
    nonce = url.searchParams.get('nonce') ?? undefined
    const callback = `/api/auth/callback/google?code=fake-code&state=${encodeURIComponent(url.searchParams.get('state')!)}`
    return request(callback, { cookie: joinCookies(cookie, cookiesFrom(toGoogle)) })
  }
}

afterEach(() => vi.restoreAllMocks())

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('GET /account', () => {
  const db = testDb()

  it('needs a login', async () => {
    const res = await request('/account')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/login?next=%2Faccount')
  })

  it("shows the account's email and offers to link Google", async () => {
    const me = await createUser(db)
    const html = await (await request('/account', { cookie: await sessionCookie(emailOf(me)) })).text()
    expect(html).toContain(emailOf(me))
    expect(html).toContain('Not linked')
    expect(html).toContain('action="/account/google"')
  })

  it('shows a linked Google account and offers to unlink it', async () => {
    const me = await createUser(db)
    const cookie = await sessionCookie(emailOf(me))
    await db.insert(account).values({
      id: crypto.randomUUID(),
      accountId: `google-${me.id}`,
      providerId: 'google',
      userId: me.id,
      idToken: `x.${b64url(JSON.stringify({ email: 'me@gmail.com' }))}.y`,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    const html = await (await request('/account', { cookie })).text()
    expect(html).toContain('Linked: me@gmail.com')
    expect(html).toContain('action="/account/google/unlink"')
  })
})

describe('linking Google with a different address', () => {
  const db = testDb()

  it('links it, and signing in with Google afterwards opens the same account', async () => {
    const me = await createUser(db)
    const cookie = await sessionCookie(emailOf(me))
    const returnFromGoogle = await fakeGoogle({ sub: `sub-${me.id}`, email: `${me.id}@gmail.example` })

    // Link, while logged in with the email address.
    const toGoogle = await request('/account/google', { method: 'POST', cookie })
    expect(toGoogle.status).toBe(303)
    expect(new URL(toGoogle.headers.get('location')!).searchParams.get('prompt')).toBe('select_account')
    const linked = await returnFromGoogle(toGoogle, cookie)
    expect(linked.headers.get('location')).toBe('/account?google=linked')
    const row = await db.select().from(account).where(and(eq(account.userId, me.id), eq(account.providerId, 'google'))).get()
    expect(row?.accountId).toBe(`sub-${me.id}`)

    // Later, logged out: "Continue with Google" lands in that same account.
    const signIn = await request('/auth/google', { method: 'POST' })
    const back = await returnFromGoogle(signIn, '')
    const googleSession = joinCookies(cookiesFrom(back).filter((c) => c.includes('session_token=')))
    expect(googleSession).not.toBe('')
    const html = await (await request('/account', { cookie: googleSession })).text()
    expect(html).toContain(emailOf(me)) // the account's own email, not the Gmail one
    expect(html).toContain(`Linked: ${me.id}@gmail.example`)
  })

  it("refuses a Google account that already logs in to someone else's account", async () => {
    const other = await createUser(db)
    await db.insert(account).values({
      id: crypto.randomUUID(),
      accountId: `sub-taken-${other.id}`,
      providerId: 'google',
      userId: other.id,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    const me = await createUser(db)
    const cookie = await sessionCookie(emailOf(me))
    const returnFromGoogle = await fakeGoogle({ sub: `sub-taken-${other.id}`, email: 'shared@gmail.example' })

    const res = await returnFromGoogle(await request('/account/google', { method: 'POST', cookie }), cookie)
    expect(res.headers.get('location')).toBe('/account?error=account_already_linked_to_different_user')
    expect(await db.select().from(account).where(eq(account.userId, me.id)).all()).toEqual([])
    const html = await (await request('/account?error=account_already_linked_to_different_user', { cookie })).text()
    expect(html).toContain('already logs in to a different account')
  })
})

describe("linking a Google account whose address has its own account", () => {
  const db = testDb()

  it('is refused, so one address never opens two accounts', async () => {
    const other = await createUser(db) // signed up with the address Google will report
    const me = await createUser(db)
    const cookie = await sessionCookie(emailOf(me))
    const returnFromGoogle = await fakeGoogle({ sub: `sub-${other.id}`, email: emailOf(other) })

    const res = await returnFromGoogle(await request('/account/google', { method: 'POST', cookie }), cookie)
    const back = new URL(res.headers.get('location')!, BASE)
    expect(back.pathname).toBe('/account')
    expect(back.searchParams.get('error')).toBe('google_email_has_account')
    expect(await db.select().from(account).where(eq(account.userId, me.id)).all()).toEqual([])
    const html = await (await request('/account?error=google_email_has_account', { cookie })).text()
    expect(html).toContain('already has its own account here')
  })

  it("can't be done through Better Auth's own endpoint (which skips that check)", async () => {
    const me = await createUser(db)
    const res = await request('/api/auth/link-social', { method: 'POST', cookie: await sessionCookie(emailOf(me)) })
    expect(res.status).toBe(404)
  })
})

describe('signing in with Google: verified addresses only', () => {
  const db = testDb()
  const googleAccounts = (userId: string) => db.select().from(account).where(eq(account.userId, userId)).all()
  const usersWith = (email: string) => db.select().from(user).where(eq(user.email, email)).all()

  it("joins an existing account with the same address when Google has verified it", async () => {
    const me = await createUser(db)
    const returnFromGoogle = await fakeGoogle({ sub: `sub-ok-${me.id}`, email: emailOf(me) })
    const back = await returnFromGoogle(await request('/auth/google', { method: 'POST' }), '')
    expect(cookiesFrom(back).some((c) => c.includes('session_token='))).toBe(true)
    expect(await googleAccounts(me.id)).toHaveLength(1)
  })

  it("doesn't join that account when Google hasn't verified the address", async () => {
    const me = await createUser(db)
    const returnFromGoogle = await fakeGoogle({ sub: `sub-unverified-${me.id}`, email: emailOf(me), email_verified: false })
    const back = await returnFromGoogle(await request('/auth/google', { method: 'POST' }), '')
    const location = new URL(back.headers.get('location')!, BASE)
    expect(location.pathname).toBe('/login')
    expect(location.searchParams.get('error')).toBe('google')
    expect(cookiesFrom(back).some((c) => c.includes('session_token='))).toBe(false)
    expect(await googleAccounts(me.id)).toEqual([])
  })

  it("doesn't create an account for an address Google hasn't verified, even with a share link", async () => {
    const { token } = await createPartyWithShareLink(db)
    const joinCookie = joinCookies(cookiesFrom(await request(`/p/${token}`)))
    const tryGoogle = async (email: string, email_verified: boolean) => {
      const returnFromGoogle = await fakeGoogle({ sub: `sub-${email}`, email, email_verified })
      await returnFromGoogle(await request('/auth/google', { method: 'POST', cookie: joinCookie }), joinCookie)
      vi.restoreAllMocks()
    }

    const unverified = `unverified-${crypto.randomUUID()}@example.test`
    await tryGoogle(unverified, false)
    expect(await usersWith(unverified)).toEqual([])

    // The same share link lets a verified Google address sign up, so the refusal above is the
    // missing verification, not the link.
    const verified = `verified-${crypto.randomUUID()}@example.test`
    await tryGoogle(verified, true)
    expect(await usersWith(verified)).toHaveLength(1)
  })
})

describe("Better Auth's own HTTP endpoints", () => {
  const db = testDb()

  // Only Google's callback is routed to Better Auth (src/index.tsx); these were reachable before.
  it.each([
    ['POST', '/api/auth/email-otp/request-password-reset'],
    ['POST', '/api/auth/update-user'],
    ['POST', '/api/auth/sign-in/magic-link'],
    ['POST', '/api/auth/sign-in/social'],
    ['GET', '/api/auth/get-session'],
  ])('%s %s is a 404', async (method, path) => {
    const me = await createUser(db)
    const res = await request(path, { method, cookie: await sessionCookie(emailOf(me)) })
    expect(res.status).toBe(404)
  })
})

describe('POST /account/google/unlink', () => {
  const db = testDb()

  async function withGoogle() {
    const me = await createUser(db)
    const cookie = await sessionCookie(emailOf(me))
    await db.insert(account).values({
      id: crypto.randomUUID(),
      accountId: `google-${me.id}`,
      providerId: 'google',
      userId: me.id,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    return { me, cookie }
  }

  it('unlinks Google, even though it was the only account row (email login still works)', async () => {
    const { me, cookie } = await withGoogle()
    const res = await request('/account/google/unlink', { method: 'POST', cookie })
    expect(res.headers.get('location')).toBe('/account?google=unlinked')
    expect(await db.select().from(account).where(eq(account.userId, me.id)).all()).toEqual([])
  })

  it('asks for a recent login when the session is over a day old', async () => {
    const { me, cookie } = await withGoogle()
    await db.update(session).set({ createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) }).where(eq(session.userId, me.id))
    const res = await request('/account/google/unlink', { method: 'POST', cookie })
    expect(res.headers.get('location')).toBe('/account?error=not_fresh')
    expect(await db.select().from(account).where(eq(account.userId, me.id)).all()).toHaveLength(1)
  })
})

describe('emailFromIdToken', () => {
  it('reads the email claim, including non-ASCII payloads', () => {
    const payload = b64url(String.fromCharCode(...new TextEncoder().encode(JSON.stringify({ name: 'Zoë', email: 'zoe@gmail.com' }))))
    expect(emailFromIdToken(`h.${payload}.s`)).toBe('zoe@gmail.com')
  })

  it('returns null for missing or broken tokens', () => {
    expect(emailFromIdToken(null)).toBeNull()
    expect(emailFromIdToken('not-a-jwt')).toBeNull()
    expect(emailFromIdToken('h.!!!.s')).toBeNull()
    expect(emailFromIdToken(`h.${b64url('{"sub":"1"}')}.s`)).toBeNull()
  })
})

describe('deleting an account', () => {
  const db = testDb()

  it('lists what will go in the confirmation', async () => {
    const mine = await createTestParty(db, 'Party I made')
    const theirs = await createTestParty(db, 'Party I joined')
    const cookie = await sessionCookie(emailOf(mine.owner))
    await addMember(db, theirs.partyId)
    await db.insert(partyMembers).values({
      partyId: theirs.partyId, userId: mine.owner.id, role: 'guest', status: 'approved', source: 'link', joinedAt: new Date(),
    })

    for (const path of ['/account', '/account/delete']) {
      const html = await (await request(path, { cookie })).text()
      expect(html).toContain('Are you sure?')
      expect(html).toMatch(/deleted, for everyone in them:.*Party I made/s)
      expect(html).toMatch(/removed from:.*Party I joined/s)
      expect(html).toContain('pattern="DELETE"')
    }
  })

  it('needs DELETE typed exactly', async () => {
    const me = await createUser(db)
    const cookie = await sessionCookie(emailOf(me))
    const res = await request('/account/delete', { cookie, form: { confirm: 'delete' } })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('Type DELETE, in capitals')
    expect(await db.select().from(user).where(eq(user.id, me.id)).get()).toBeDefined()
  })

  it('needs a login from the last day', async () => {
    const me = await createUser(db)
    const cookie = await sessionCookie(emailOf(me))
    await db.update(session).set({ createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) }).where(eq(session.userId, me.id))
    const res = await request('/account/delete', { cookie, form: { confirm: 'DELETE' } })
    expect(res.status).toBe(403)
    expect(await res.text()).toContain('needs a recent login')
    expect(await db.select().from(user).where(eq(user.id, me.id)).get()).toBeDefined()
  })

  it('deletes the account and its parties, logs out, and says so', async () => {
    const { owner, partyId } = await createTestParty(db)
    const cookie = await sessionCookie(emailOf(owner))
    const res = await request('/account/delete', { cookie, form: { confirm: 'DELETE' } })

    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/login?deleted=1')
    expect(res.headers.getSetCookie().some((c) => c.includes('session_token=;') && /max-age=0/i.test(c))).toBe(true)
    expect(await db.select().from(user).where(eq(user.id, owner.id)).get()).toBeUndefined()
    expect(await db.select().from(parties).where(eq(parties.id, partyId)).get()).toBeUndefined()

    expect((await request('/account', { cookie })).headers.get('location')).toBe('/login?next=%2Faccount')
    expect(await (await request('/login?deleted=1')).text()).toContain('Your account has been deleted.')
  })
})
