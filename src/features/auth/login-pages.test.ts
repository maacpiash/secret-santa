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
// The pages the login form leads to are reached by redirect (Post/Redirect/Get), so refreshing one
// reloads it instead of posting the form again: no second email, and no second try at a code.
import { exports } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cookiesFrom, joinCookies } from '../../../tests/fake-google'
import { Browser, Inbox } from '../../../tests/flows/browser'
import {
	createTestParty,
	createUser,
	emailOf,
	fakeSiteverify,
	inviteByEmail,
	platformOwner,
	sessionCookie,
	testDb,
} from '../../../tests/fixtures'
import { verification } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { loginEmailRequests } from '../../infrastructure/data/schema'
import { TURNSTILE_FIELD } from '../../infrastructure/security/turnstile'
import { addressHash } from '../../presentation/audit'

const BASE = 'http://localhost:8787'

function request(path: string, opts: { cookie?: string; form?: Record<string, string> } = {}) {
	const headers = new Headers({ origin: BASE })
	if (opts.cookie) headers.set('cookie', opts.cookie)
	const body = opts.form ? new URLSearchParams(opts.form) : undefined
	if (body) headers.set('content-type', 'application/x-www-form-urlencoded')
	return exports.default.fetch(
		new Request(`${BASE}${path}`, { method: body ? 'POST' : 'GET', headers, body, redirect: 'manual' })
	)
}

const textOf = async (res: Response) =>
	(await res.text())
		.replaceAll(/<[^>]+>/g, ' ')
		.replaceAll('&#39;', "'")
		.replaceAll(/\s+/g, ' ')
const fresh = () => `new-${crypto.randomUUID()}@example.test`
const askFor = (email: string, next = '/', cookie = '') =>
	request('/login', { cookie, form: { email, next, [TURNSTILE_FIELD]: 'solved' } })

const emailsCounted = async (db: Db, email: string) =>
	(
		await db
			.select()
			.from(loginEmailRequests)
			.where(eq(loginEmailRequests.addressHash, await addressHash(email)))
			.all()
	).length
/** A new address that may sign up: its invite is open in this browser (the join cookie). */
async function openInvite(db: Db) {
	const email = fresh()
	const { owner, partyId } = await createTestParty(db)
	const token = await inviteByEmail(db, owner, partyId, email)
	return { email, cookie: joinCookies(cookiesFrom(await request(`/i/${token}`))) }
}
const codeRows = async (db: Db, email: string) =>
	(await db.select().from(verification).all()).filter(v => v.identifier.includes(email))

afterEach(() => vi.restoreAllMocks())

describe('after asking for a login link', () => {
	const db = testDb()

	it('redirects to a page that names the address, and reloading it sends nothing', async () => {
		fakeSiteverify()
		const email = emailOf(await createUser(db))
		const res = await askFor(email)
		expect(res.status).toBe(303)
		expect(res.headers.get('location')).toBe('/login/sent')

		const cookie = joinCookies(cookiesFrom(res))
		for (let i = 0; i < 2; i++) {
			const page = await request('/login/sent', { cookie })
			expect(page.status).toBe(200)
			expect(await textOf(page)).toContain(`We've sent a login link to ${email}`)
		}
		expect(await emailsCounted(db, email)).toBe(1)
	})

	it('goes back to the login form without the cookie', async () => {
		const res = await request('/login/sent')
		expect(res.status).toBe(302)
		expect(res.headers.get('location')).toBe('/login')
	})

	it('keeps the address for 5 minutes, and forgets it on logging in, so after logout the page names nobody', async () => {
		fakeSiteverify()
		const email = emailOf(await createUser(db))
		const sent = (await askFor(email)).headers.getSetCookie().find(c => c.startsWith('link_sent_to='))
		expect(sent).toMatch(/Max-Age=300\b/)

		const browser = new Browser(new Inbox(), email)
		await browser.logIn('Ada')
		await browser.post('/logout')
		expect((await browser.get('/login/sent')).path).toBe('/login')
	})
})

describe('after asking for a sign-up code', () => {
	const db = testDb()
	const next = '/parties/somewhere'

	async function codePage(email: string, join = '') {
		const res = await askFor(email, next, join)
		expect(res.status).toBe(303)
		const location = new URL(res.headers.get('location')!, BASE)
		expect(location.pathname).toBe('/login/code')
		expect(location.searchParams.get('next')).toBe(next)
		return { cookie: joinCookies(join, cookiesFrom(res)), path: location.pathname + location.search }
	}

	it('redirects to the code page, which takes the address from this browser, and reloading it sends nothing', async () => {
		fakeSiteverify()
		const invite = await openInvite(db)
		const { email } = invite
		const { cookie, path } = await codePage(email, invite.cookie)
		for (let i = 0; i < 2; i++) {
			const page = await request(path, { cookie })
			expect(page.status).toBe(200)
			const html = await page.text()
			expect(html).toContain(`name="email" value="${email}"`)
			expect(html).toContain(`name="next" value="${next}"`)
		}
		expect(await emailsCounted(db, email)).toBe(1)
		expect(await codeRows(db, email)).toHaveLength(1)
	})

	it('names no address without the code cookie, and says why on the login form', async () => {
		const res = await request(`/login/code?next=${encodeURIComponent(next)}&email=someone@example.test`)
		expect(res.status).toBe(302)
		const location = new URL(res.headers.get('location')!, BASE)
		expect(location.pathname).toBe('/login')
		expect(location.searchParams.get('next')).toBe(next)
		const text = await textOf(await request(location.pathname + location.search))
		expect(text).toContain('Codes last 5 minutes and only work in the browser that asked for them.')
	})

	it('sends mistakes back to the code page by redirect, so reloading it tries nothing', async () => {
		fakeSiteverify()
		const invite = await openInvite(db)
		const { email } = invite
		const { cookie } = await codePage(email, invite.cookie)
		const verify = (otp: string, name: string) =>
			request('/login/verify', { cookie, form: { email, otp, name, next } })

		const incomplete = await verify('12', 'Ada')
		expect(incomplete.status).toBe(303)
		expect(await textOf(await request(incomplete.headers.get('location')!, { cookie }))).toContain(
			'Enter the 6-digit code and your name.'
		)

		const before = (await codeRows(db, email)).map(v => v.value)
		expect(before).toHaveLength(1)
		const wrong = await verify(before[0]?.includes('000000') ? '111111' : '000000', 'Ada')
		expect(wrong.status).toBe(303)
		const location = wrong.headers.get('location')!
		const afterTry = (await codeRows(db, email)).map(v => v.value)
		expect(afterTry).not.toEqual(before) // the try was counted
		const page = await request(location, { cookie })
		expect(await textOf(page)).toContain("That code didn't work.")
		await request(location, { cookie })
		expect((await codeRows(db, email)).map(v => v.value)).toEqual(afterTry)
	})

	it("shows no error for an `error` that isn't one of its own, such as `constructor`", async () => {
		fakeSiteverify()
		const invite = await openInvite(db)
		const { cookie } = await codePage(invite.email, invite.cookie)
		for (const error of ['constructor', 'toString', '__proto__', 'nope']) {
			const html = await (await request(`/login/code?next=%2F&error=${error}`, { cookie })).text()
			expect(html, error).toContain('name="otp"')
			expect(html, error).not.toContain('class="error"')
		}
	})

	it('sends someone already logged in on to where they were going', async () => {
		const cookie = await sessionCookie(fresh())
		const res = await request(`/login/code?next=${encodeURIComponent(next)}`, { cookie })
		expect(res.headers.get('location')).toBe(next)
	})
})

describe('pages that send you elsewhere', () => {
	const db = testDb()

	it('sends someone already logged in past the login pages', async () => {
		const cookie = await sessionCookie(fresh())
		expect((await request('/login?next=/account', { cookie })).headers.get('location')).toBe('/account')
		expect((await request('/login/sent', { cookie })).headers.get('location')).toBe('/')
	})

	it('goes back to the login form from a login link without its token', async () => {
		expect((await request('/auth/continue')).headers.get('location')).toBe('/login')
		const posted = await request('/auth/continue', { form: { token: '' } })
		expect(posted.status).toBe(400)
	})

	it('logs out to the login form, coming back to `next` after logging in again', async () => {
		const loggedOut = await request('/logout', { form: {} })
		expect(loggedOut.headers.get('location')).toBe('/login')
		const cookie = await sessionCookie(fresh())
		const res = await request('/logout', { cookie, form: { next: '/i/some-invite' } })
		expect(res.headers.get('location')).toBe(`/login?next=${encodeURIComponent('/i/some-invite')}`)
	})

	it("won't delete the platform owner's account, on the page or by the form", async () => {
		const cookie = await sessionCookie((await platformOwner(db)).email)
		for (const form of [undefined, { confirm: 'DELETE' }]) {
			const res = await request('/account/delete', { cookie, form })
			expect(res.status).toBe(403)
			expect(await textOf(res)).toContain("The platform owner's account can't be deleted.")
		}
	})
})
