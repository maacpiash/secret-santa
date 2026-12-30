/*
 * Secret Santa: a web app for running Secret Santa gift swaps, with private draws.
 * Copyright (C) 2026  Mohammad Abdul Ahad Chowdhury
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */
// The account page and linking Google, over HTTP with real Better Auth sessions. Google itself
// is faked (tests/fake-google.ts), so the whole link-then-sign-in round trip runs through Better
// Auth's real callback.
import { exports } from 'cloudflare:workers'
import { and, eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { b64url, cookiesFrom, fakeGoogle, joinCookies } from '../../../tests/fake-google'
import {
	addMember,
	createPartyWithShareLink,
	createTestParty,
	createUser,
	emailOf,
	sessionCookie,
	testDb,
} from '../../../tests/fixtures'
import { account, session, user } from '../../infrastructure/data/auth-schema'
import { parties, partyMembers } from '../../infrastructure/data/schema'
import { emailFromIdToken } from './google-account'

const BASE = 'http://localhost:8787'

function request(path: string, opts: { method?: string; cookie?: string; form?: Record<string, string> } = {}) {
	const headers = new Headers({ origin: BASE })
	if (opts.cookie) headers.set('cookie', opts.cookie)
	const body = opts.form ? new URLSearchParams(opts.form) : undefined
	if (body) headers.set('content-type', 'application/x-www-form-urlencoded')
	const method = opts.method ?? (body ? 'POST' : 'GET')
	return exports.default.fetch(new Request(`${BASE}${path}`, { method, headers, body, redirect: 'manual' }))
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

	it("shows no notice for a `google` that isn't one of its own, and the general error for such an `error`", async () => {
		const cookie = await sessionCookie(emailOf(await createUser(db)))
		const plain = await (await request('/account', { cookie })).text()
		for (const key of ['constructor', 'toString', '__proto__']) {
			expect(await (await request(`/account?google=${key}`, { cookie })).text(), key).toBe(plain)
			const html = await (await request(`/account?error=${key}`, { cookie })).text()
			expect(html, key).toContain('<p class="error">Google wasn&#39;t linked. Please try again.</p>')
		}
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
		const row = await db
			.select()
			.from(account)
			.where(and(eq(account.userId, me.id), eq(account.providerId, 'google')))
			.get()
		expect(row?.accountId).toBe(`sub-${me.id}`)

		// Later, logged out: "Continue with Google" lands in that same account.
		const signIn = await request('/auth/google', { method: 'POST' })
		const back = await returnFromGoogle(signIn, '')
		const googleSession = joinCookies(cookiesFrom(back).filter(c => c.includes('session_token=')))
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

describe('linking a Google account whose address has its own account', () => {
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

	it('joins an existing account with the same address when Google has verified it', async () => {
		const me = await createUser(db)
		const returnFromGoogle = await fakeGoogle({ sub: `sub-ok-${me.id}`, email: emailOf(me) })
		const back = await returnFromGoogle(await request('/auth/google', { method: 'POST' }), '')
		expect(cookiesFrom(back).some(c => c.includes('session_token='))).toBe(true)
		expect(await googleAccounts(me.id)).toHaveLength(1)
	})

	it("doesn't join that account when Google hasn't verified the address", async () => {
		const me = await createUser(db)
		const returnFromGoogle = await fakeGoogle({
			sub: `sub-unverified-${me.id}`,
			email: emailOf(me),
			email_verified: false,
		})
		const back = await returnFromGoogle(await request('/auth/google', { method: 'POST' }), '')
		const location = new URL(back.headers.get('location')!, BASE)
		expect(location.pathname).toBe('/login')
		expect(location.searchParams.get('error')).toBe('google')
		expect(cookiesFrom(back).some(c => c.includes('session_token='))).toBe(false)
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

	it('goes back to the account page when there is no Google account to unlink, and says when one was', async () => {
		const cookie = await sessionCookie(emailOf(await createUser(db)))
		expect((await request('/account/google/unlink', { method: 'POST', cookie })).headers.get('location')).toBe(
			'/account'
		)
		const page = await (await request('/account?google=unlinked', { cookie })).text()
		expect(page).toContain('Google is unlinked. You can still log in with your email.')
	})

	it('says Google is linked when it doesn’t know the Google address', async () => {
		const { cookie } = await withGoogle()
		expect(await (await request('/account', { cookie })).text()).toMatch(/<dt>Google<\/dt>\s*<dd>Linked<\/dd>/)
	})

	it('unlinks Google, even though it was the only account row (email login still works)', async () => {
		const { me, cookie } = await withGoogle()
		const res = await request('/account/google/unlink', { method: 'POST', cookie })
		expect(res.headers.get('location')).toBe('/account?google=unlinked')
		expect(await db.select().from(account).where(eq(account.userId, me.id)).all()).toEqual([])
	})

	it('asks for a recent login when the session is over a day old', async () => {
		const { me, cookie } = await withGoogle()
		await db
			.update(session)
			.set({ createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) })
			.where(eq(session.userId, me.id))
		const res = await request('/account/google/unlink', { method: 'POST', cookie })
		expect(res.headers.get('location')).toBe('/account?error=not_fresh')
		expect(await db.select().from(account).where(eq(account.userId, me.id)).all()).toHaveLength(1)
	})
})

describe('emailFromIdToken', () => {
	it('reads the email claim, including non-ASCII payloads', () => {
		const payload = b64url(
			String.fromCharCode(...new TextEncoder().encode(JSON.stringify({ name: 'Zoë', email: 'zoe@gmail.com' })))
		)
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
			partyId: theirs.partyId,
			userId: mine.owner.id,
			role: 'guest',
			status: 'approved',
			source: 'link',
			joinedAt: new Date(),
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
		await db
			.update(session)
			.set({ createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) })
			.where(eq(session.userId, me.id))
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
		expect(res.headers.getSetCookie().some(c => c.includes('session_token=;') && /max-age=0/i.test(c))).toBe(true)
		expect(await db.select().from(user).where(eq(user.id, owner.id)).get()).toBeUndefined()
		expect(await db.select().from(parties).where(eq(parties.id, partyId)).get()).toBeUndefined()

		expect((await request('/account', { cookie })).headers.get('location')).toBe('/login?next=%2Faccount')
		expect(await (await request('/login?deleted=1')).text()).toContain('Your account has been deleted.')
	})
})
