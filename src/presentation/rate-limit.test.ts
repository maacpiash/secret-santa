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
// The rate limits on login and invite routes, through the real app with stand-in limiters
// (the test runtime's own limiters are set high in vitest.config.ts; see there).
import { env } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestParty, emailOf, fakeSiteverify, platformOwner, sessionCookie, testDb } from '../../tests/fixtures'
import { TURNSTILE_FIELD } from '../infrastructure/security/turnstile'
import app from '../index'

const BASE = 'http://localhost:8787'
const IP = '203.0.113.7'
const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext

/** Lets each key through `allowed` times, then refuses it. */
function limiter(allowed: number) {
	const counts = new Map<string, number>()
	return {
		counts,
		limit: async ({ key }: { key: string }) => {
			counts.set(key, (counts.get(key) ?? 0) + 1)
			return { success: counts.get(key)! <= allowed }
		},
	}
}
const roomy = () => limiter(1_000)

function post(
	path: string,
	form: Record<string, string>,
	bindings: Record<string, unknown>,
	opts: { cookie?: string; ip?: string } = {}
) {
	const headers = new Headers({
		origin: BASE,
		'content-type': 'application/x-www-form-urlencoded',
		'cf-connecting-ip': opts.ip ?? IP,
	})
	if (opts.cookie) headers.set('cookie', opts.cookie)
	const init = { method: 'POST', headers, body: new URLSearchParams(form), redirect: 'manual' as const }
	return app.request(`${BASE}${path}`, init, { ...env, ...bindings }, ctx)
}

describe('login rate limits', () => {
	beforeEach(() => {
		fakeSiteverify()
	})
	afterEach(() => vi.restoreAllMocks())
	const solved = { [TURNSTILE_FIELD]: 'solved-token' }

	it('counts every login form against one budget per IP', async () => {
		const byIp = limiter(2)
		const bindings = { AUTH_IP_LIMITER: byIp, LOGIN_EMAIL_LIMITER: roomy() }
		const email = `ip-${crypto.randomUUID()}@example.test`

		expect((await post('/login', { email, ...solved }, bindings)).status).toBe(303)
		expect((await post('/login', { email, ...solved }, bindings)).status).toBe(303)
		const third = await post('/login', { email, ...solved }, bindings)
		expect(third.status).toBe(429)
		expect(third.headers.get('retry-after')).toBe('60')
		expect(await third.text()).toContain('Too many login attempts')
		// The other login forms share the budget.
		expect((await post('/auth/continue', { token: 'x' }, bindings)).status).toBe(429)
		expect((await post('/login/verify', { email, otp: '123456', name: 'A' }, bindings)).status).toBe(429)
		expect((await post('/auth/google', {}, bindings)).status).toBe(429)
		expect([...byIp.counts.keys()]).toEqual([IP])
	})

	it('limits login emails per address, whoever asks and however it is typed', async () => {
		const byEmail = limiter(1)
		const bindings = { AUTH_IP_LIMITER: roomy(), LOGIN_EMAIL_LIMITER: byEmail }
		const email = `inbox-${crypto.randomUUID()}@example.test`

		expect((await post('/login', { email, ...solved }, bindings, { ip: '198.51.100.1' })).status).toBe(303)
		const again = await post('/login', { email: ` ${email.toUpperCase()} `, ...solved }, bindings, {
			ip: '198.51.100.2',
		})
		expect(again.status).toBe(429)
		expect(await again.text()).toContain('Too many login emails for that address')
		expect([...byEmail.counts.keys()]).toEqual([email])
	})

	it('fails closed when the limiter itself errors', async () => {
		const broken = { limit: async () => Promise.reject(new Error('limiter down')) }
		const res = await post(
			'/login',
			{ email: 'someone@example.test' },
			{ AUTH_IP_LIMITER: broken, LOGIN_EMAIL_LIMITER: roomy() }
		)
		expect(res.status).toBe(429)
	})
})

describe('invite rate limits', () => {
	const db = testDb()

	it('limits sends and resends per host', async () => {
		const { owner, partyId } = await createTestParty(db)
		const cookie = await sessionCookie(emailOf(owner))
		const byHost = limiter(1)
		const bindings = { INVITE_LIMITER: byHost }

		const first = await post(
			`/parties/${partyId}/invites`,
			{ emails: `a-${crypto.randomUUID()}@example.test`, role: 'guest' },
			bindings,
			{ cookie }
		)
		expect(first.status).toBe(303)
		const second = await post(
			`/parties/${partyId}/invites`,
			{ emails: `b-${crypto.randomUUID()}@example.test`, role: 'guest' },
			bindings,
			{ cookie }
		)
		expect(second.status).toBe(429)
		expect(await second.text()).toContain('sent a lot of invites')
		expect((await post(`/parties/${partyId}/invites/any-invite/resend`, {}, bindings, { cookie })).status).toBe(429)
		expect([...byHost.counts.keys()]).toEqual([owner.id])
	})
})

describe('organiser invite rate limits', () => {
	const db = testDb()

	it('limits the platform owner’s sends and resends, pointing back to the organisers page', async () => {
		const { actor, email } = await platformOwner(db)
		const cookie = await sessionCookie(email)
		const byOwner = limiter(1)
		const bindings = { INVITE_LIMITER: byOwner }
		const invite = () =>
			post('/platform/organisers/invite', { email: `o-${crypto.randomUUID()}@example.test` }, bindings, {
				cookie,
			})

		expect((await invite()).status).toBe(303)
		const second = await invite()
		expect(second.status).toBe(429)
		const html = await second.text()
		expect(html).toContain('sent a lot of invites')
		expect(html).toContain('href="/platform/organisers"')
		expect((await post('/platform/organisers/invites/any-invite/resend', {}, bindings, { cookie })).status).toBe(
			429
		)
		expect([...byOwner.counts.keys()]).toEqual([actor.id])
	})
})
