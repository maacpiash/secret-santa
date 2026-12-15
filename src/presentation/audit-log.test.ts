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
// The audit events (infrastructure/log.ts): that the main ones are logged with ids, and that no
// log line ever holds an email address, a name, a code or a token.
import { env } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
	addMember,
	createPartyWithShareLink,
	emailOf,
	fakeSiteverify,
	sessionCookie,
	testDb,
} from '../../tests/fixtures'
import app from '../index'
import { sha256Hex } from '../infrastructure/security/tokens'
import { TURNSTILE_FIELD } from '../infrastructure/security/turnstile'

const BASE = 'http://localhost:8787'
const IP = '203.0.113.42'
const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext

function post(path: string, form: Record<string, string>, cookie?: string) {
	const headers = new Headers({
		origin: BASE,
		'content-type': 'application/x-www-form-urlencoded',
		'cf-connecting-ip': IP,
	})
	if (cookie) headers.set('cookie', cookie)
	return app.request(
		`${BASE}${path}`,
		{ method: 'POST', headers, body: new URLSearchParams(form), redirect: 'manual' },
		env,
		ctx
	)
}

let lines: unknown[][] = []
const events = () =>
	lines
		.map(([first]) => first)
		.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null && 'event' in x)
const event = (name: string) => events().filter((e) => e.event === name)

beforeEach(() => {
	lines = []
	vi.spyOn(console, 'log').mockImplementation((...args) => void lines.push(args))
})
afterEach(() => vi.restoreAllMocks())

describe('audit events', () => {
	const db = testDb()

	it('log login requests and refusals with a hash of the address, and the IP on refusals', async () => {
		const email = `audit-${crypto.randomUUID()}@example.test`
		const hash = await sha256Hex(email)

		fakeSiteverify(() => ({ success: false, 'error-codes': ['invalid-input-response'] }))
		await post('/login', { email, [TURNSTILE_FIELD]: 'forged' })
		expect(event('login.refused')).toEqual([
			{ event: 'login.refused', userId: null, ip: IP, reason: 'bot_check', addressHash: hash },
		])

		vi.mocked(globalThis.fetch).mockRestore()
		fakeSiteverify()
		await post('/login', { email, [TURNSTILE_FIELD]: 'solved' })
		expect(event('login.email_requested')).toEqual([
			{ event: 'login.email_requested', userId: null, method: 'code', addressHash: hash },
		])

		await post('/login/verify', { email, otp: '123456', name: 'Ann' }) // the code cookie isn't sent
		expect(event('login.code_failed')).toEqual([
			{ event: 'login.code_failed', userId: null, ip: IP, reason: 'other_browser', addressHash: hash },
		])
	})

	it('log sign-ups and logins from Better Auth, with the user id and how', async () => {
		const email = `audit-${crypto.randomUUID()}@example.test`
		await sessionCookie(email) // a real code sign-up
		const signup = event('signup.succeeded')[0]
		expect(signup).toMatchObject({ event: 'signup.succeeded', via: '/sign-in/email-otp' })
		expect(event('login.succeeded')[0]).toMatchObject({
			event: 'login.succeeded',
			userId: signup.userId,
			via: '/sign-in/email-otp',
		})
	})

	it('log host actions with the party and member ids', async () => {
		const { owner, partyId } = await createPartyWithShareLink(db)
		const pending = await addMember(db, partyId, { status: 'pending' })
		const cookie = await sessionCookie(emailOf(owner))
		lines = []

		await post(`/parties/${partyId}/members/${pending.id}/approve`, {}, cookie)
		expect(event('member.approved')).toEqual([
			{ event: 'member.approved', userId: owner.id, partyId, memberId: pending.id },
		])

		await post(
			`/parties/${partyId}/invites`,
			{ emails: `friend-${crypto.randomUUID()}@example.test`, role: 'guest' },
			cookie
		)
		expect(event('invites.sent')).toEqual([
			{ event: 'invites.sent', userId: owner.id, partyId, role: 'guest', sent: 1 },
		])
	})

	it('never hold an email address, a name or a token', async () => {
		const email = `secret-${crypto.randomUUID()}@example.test`
		const name = `Name-${crypto.randomUUID()}`
		fakeSiteverify()

		const cookie = await sessionCookie(email, name) // signs up, through Better Auth's hooks
		const { owner, partyId, token } = await createPartyWithShareLink(db)
		await post('/login', { email, [TURNSTILE_FIELD]: 'solved' })
		await post('/login/verify', { email, otp: '000000', name })
		await post('/auth/continue', { token: 'not-a-real-magic-link-token' })
		await post(`/p/${token}`, {}, cookie)
		await post(
			`/parties/${partyId}/invites`,
			{ emails: `invitee-${crypto.randomUUID()}@example.test`, role: 'guest' },
			await sessionCookie(emailOf(owner))
		)
		await post('/logout', {}, cookie)

		// The audit events only: in tests (and local dev) the console mailer prints whole emails on purpose.
		const logged = JSON.stringify(events())
		expect(events().map((e) => e.event)).toEqual(
			expect.arrayContaining([
				'signup.succeeded',
				'login.email_requested',
				'login.code_failed',
				'login.link_failed',
				'party.joined_by_link',
				'invites.sent',
				'logout',
			])
		)
		for (const secret of [email, 'secret-', 'invitee-', name, token, 'not-a-real-magic-link-token', '000000']) {
			expect(logged).not.toContain(secret)
		}
	})
})
