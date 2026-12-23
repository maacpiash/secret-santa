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
// Someone opens an invite, then logs in with a different address: they're told which address the
// invite is for, instead of waiting for a code that never comes (find-invite-mismatch.ts).
import { exports } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cookiesFrom, fakeGoogle, joinCookies } from '../../../tests/fake-google'
import {
	captureMailer,
	createPartyWithShareLink,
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
import { invites, loginEmailRequests } from '../../infrastructure/data/schema'
import { TURNSTILE_FIELD } from '../../infrastructure/security/turnstile'
import { addressHash } from '../../presentation/audit'
import { inviteOrganiser } from '../platform/invite-organiser' // a test may reach across features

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

/** The page's text, as someone reads it: tags dropped, apostrophes unescaped. */
const textOf = async (res: Response) =>
	(await res.text())
		.replaceAll(/<[^>]+>/g, ' ')
		.replaceAll('&#39;', "'")
		.replaceAll(/\s+/g, ' ')
const fresh = (label: string) => `${label}-${crypto.randomUUID()}@example.test`
/** Posts the login form and, as a browser does, follows its redirect to the page it lands on. */
async function login(email: string, cookie: string, next: string) {
	const res = await request('/login', { cookie, form: { email, next, [TURNSTILE_FIELD]: 'solved' } })
	const to = res.headers.get('location')
	return res.status === 303 && to ? request(to, { cookie: joinCookies(cookie, cookiesFrom(res)) }) : res
}

/** Codes Better Auth holds for `email` (their identifiers name the address). */
const codesFor = async (db: Db, email: string) =>
	(await db.select().from(verification).all()).filter(v => v.identifier.includes(email)).length
const dailyCountFor = async (db: Db, email: string) =>
	(
		await db
			.select()
			.from(loginEmailRequests)
			.where(eq(loginEmailRequests.addressHash, await addressHash(email)))
			.all()
	).length

/** A party invite to `invited`, opened in a browser: its join cookie and the invite's path. */
async function openPartyInvite(db: Db, invited: string) {
	const { owner, partyId } = await createTestParty(db, 'Family Christmas')
	const token = await inviteByEmail(db, owner, partyId, invited)
	const landing = await request(`/i/${token}`)
	return { cookie: joinCookies(cookiesFrom(landing)), path: `/i/${token}`, token }
}

afterEach(() => vi.restoreAllMocks())

describe('logging in by email with another address than the invite', () => {
	const db = testDb()

	it('says which address the invite is for, sends nothing and counts nothing', async () => {
		fakeSiteverify()
		const invited = fresh('invited')
		const other = fresh('other')
		const { cookie, path } = await openPartyInvite(db, invited)

		const res = await login(other, cookie, path)
		expect(res.status).toBe(400)
		const text = await textOf(res)
		expect(text).toContain(`Your invite is for ${invited}, so codes only go to that address: enter it below.`)
		expect(text).toContain(`To use ${other} instead, ask whoever invited you to invite that address.`)
		expect(await (await login(other, cookie, path)).text()).toContain(`name="next" value="${path}"`) // still on the way back to the invite
		expect(await codesFor(db, other)).toBe(0)
		expect(await dailyCountFor(db, other)).toBe(0)

		// The invited address still gets its code.
		const right = await login(invited, cookie, path)
		expect(right.status).toBe(200)
		expect(await codesFor(db, invited)).toBe(1)
	})

	it('works the same for an organiser invite', async () => {
		fakeSiteverify()
		const invited = fresh('organiser')
		const { sent, mailer } = captureMailer()
		await inviteOrganiser({ db, mailer, baseUrl: BASE }, (await platformOwner(db)).actor, { email: invited })
		const token = /\/o\/([A-Za-z0-9_-]+)/.exec(sent[0].text)![1]
		const cookie = joinCookies(cookiesFrom(await request(`/o/${token}`)))
		expect(await textOf(await login(fresh('other'), cookie, `/o/${token}`))).toContain(
			`Your invite is for ${invited}`
		)
	})

	it('logs an existing account in as usual: the invite page then says it’s the wrong address', async () => {
		fakeSiteverify()
		const { cookie, path } = await openPartyInvite(db, fresh('invited'))
		const someone = await createUser(db)
		const res = await login(emailOf(someone), cookie, path)
		expect(res.status).toBe(200)
		expect(await textOf(res)).toContain("We've sent a login link")
	})

	it('says nothing when there is nothing to say', async () => {
		fakeSiteverify()
		// A cancelled invite: no address can sign up with it, so naming one wouldn't help.
		const cancelled = fresh('cancelled')
		const dead = await openPartyInvite(db, cancelled)
		await db.update(invites).set({ revokedAt: new Date() }).where(eq(invites.email, cancelled))
		// A share link: any address may sign up with it.
		const { token } = await createPartyWithShareLink(db)
		const link = joinCookies(cookiesFrom(await request(`/p/${token}`)))

		for (const [cookie, next] of [
			[dead.cookie, dead.path],
			[link, `/p/${token}`],
			['', '/'],
		]) {
			const res = await login(fresh('other'), cookie, next)
			expect(res.status, next).toBe(200)
			expect(await textOf(res), next).toContain('can join, we')
		}
	})

	it('leaves the platform owner’s own address alone', async () => {
		fakeSiteverify()
		const { cookie, path } = await openPartyInvite(db, fresh('invited'))
		const res = await login('owner@example.test', cookie, path) // PLATFORM_OWNER_EMAIL in vitest.config.ts
		expect(res.status).toBe(200)
		expect(await textOf(res)).not.toContain('Your invite is for')
	})
})

describe('continuing with Google with another address than the invite', () => {
	const db = testDb()

	async function googleWith(email: string, cookie: string, next: string) {
		const returnFromGoogle = await fakeGoogle({ sub: `sub-${crypto.randomUUID()}`, email })
		const toGoogle = await request('/auth/google', { cookie, form: { next } })
		const back = await returnFromGoogle(toGoogle, cookie)
		return { back, page: await request(back.headers.get('location')!, { cookie }) }
	}

	it('says which address the invite is for, and keeps the way back to it', async () => {
		const invited = fresh('invited')
		const { cookie, path } = await openPartyInvite(db, invited)
		const { back, page } = await googleWith(fresh('gmail'), cookie, path)
		expect(back.status).toBe(302)
		const location = new URL(back.headers.get('location')!, BASE)
		expect(location.pathname).toBe('/login')
		expect(location.searchParams.getAll('error')[0]).toBe('google')
		expect(location.searchParams.get('next')).toBe(path)
		const html = await page.text()
		expect(html).toContain(`name="next" value="${path}"`)
		const text = html.replaceAll(/<[^>]+>/g, ' ').replaceAll('&#39;', "'")
		expect(text).toContain(`Your invite is for ${invited}, so only that address can sign up`)
		expect(text).not.toContain('without an invite')
	})

	it('keeps the general message without an invite', async () => {
		const { token } = await createPartyWithShareLink(db)
		const link = joinCookies(cookiesFrom(await request(`/p/${token}`)))
		for (const cookie of ['', link]) {
			// A share link lets any address sign up, so Google failing there isn't about the address.
			const res = await request('/login?error=google&error=unable_to_create_user', { cookie })
			expect(await textOf(res)).toContain("can't sign up without an invite")
		}
	})
})

describe('logged in with another address than the invite', () => {
	const db = testDb()

	it('says how to use this address instead', async () => {
		const { path } = await openPartyInvite(db, fresh('invited'))
		const cookie = await sessionCookie(emailOf(await createUser(db)))
		expect(await textOf(await request(path, { cookie }))).toContain('ask the host to invite that address')
		const accept = await request(path, { cookie, form: {} })
		expect(accept.status).toBe(403)
		expect(await textOf(accept)).toContain('ask the host to invite the address you')
	})
})

describe('the log', () => {
	const db = testDb()
	let lines: unknown[] = []
	const event = (name: string) =>
		lines.filter(
			(x): x is Record<string, unknown> =>
				typeof x === 'object' && x !== null && (x as { event?: unknown }).event === name
		)
	const spyOnLog = () => vi.spyOn(console, 'log').mockImplementation(first => void lines.push(first))

	it('tells each wrong-address case apart, with ids and a reason, never an address', async () => {
		lines = []
		fakeSiteverify()
		spyOnLog()
		const invited = fresh('invited')
		const other = fresh('other')
		const { cookie, path } = await openPartyInvite(db, invited)

		// Typed another address with no account.
		await login(other, cookie, path)
		expect(event('login.refused')).toEqual([
			expect.objectContaining({ reason: 'not_invited_address', addressHash: await addressHash(other) }),
		])

		// Google with another address: the sign-up hook says why it refused.
		const returnFromGoogle = await fakeGoogle({ sub: `sub-${crypto.randomUUID()}`, email: fresh('gmail') })
		await returnFromGoogle(await request('/auth/google', { cookie, form: { next: path } }), cookie)
		expect(event('signup.refused')).toEqual([expect.objectContaining({ reason: 'not_invited_address' })])

		// Logged in with another address, then pressed Accept.
		const someone = await createUser(db)
		await request(path, { cookie: await sessionCookie(emailOf(someone)), form: {} })
		expect(event('invite.refused')).toEqual([
			expect.objectContaining({ userId: someone.id, reason: 'wrong_email' }),
		])

		const logged = JSON.stringify(lines)
		for (const address of [invited, other]) expect(logged).not.toContain(address)
	})

	it('still logs Google without an invite as not_invited', async () => {
		lines = []
		spyOnLog()
		const returnFromGoogle = await fakeGoogle({ sub: `sub-${crypto.randomUUID()}`, email: fresh('stranger') })
		await returnFromGoogle(await request('/auth/google', { form: { next: '/' } }), '')
		expect(event('signup.refused')).toEqual([expect.objectContaining({ reason: 'not_invited' })])
	})

	it('logs a refused organiser invite too', async () => {
		lines = []
		const { sent, mailer } = captureMailer()
		await inviteOrganiser({ db, mailer, baseUrl: BASE }, (await platformOwner(db)).actor, {
			email: fresh('organiser'),
		})
		const token = /\/o\/([A-Za-z0-9_-]+)/.exec(sent[0].text)![1]
		const cookie = await sessionCookie(emailOf(await createUser(db)))
		spyOnLog()
		await request(`/o/${token}`, { cookie, form: {} })
		expect(event('organiser_invite.refused')).toEqual([expect.objectContaining({ reason: 'wrong_email' })])
	})
})
