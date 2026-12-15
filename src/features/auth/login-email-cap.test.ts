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
import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createUser, emailOf, fakeSiteverify, testDb } from '../../../tests/fixtures'
import app from '../../index'
import { loginEmailRequests } from '../../infrastructure/data/schema'
import { sha256Hex } from '../../infrastructure/security/tokens'
import { TURNSTILE_FIELD } from '../../infrastructure/security/turnstile'
import { claimLoginEmail, DAILY_LOGIN_EMAILS } from './login-email-cap'

const db = testDb()
const HOUR = 60 * 60 * 1000
const fresh = () => `cap-${crypto.randomUUID()}@example.test`
const at = (ms: number) => () => new Date(ms)
const rowsFor = async (email: string) =>
	db
		.select()
		.from(loginEmailRequests)
		.where(eq(loginEmailRequests.addressHash, await sha256Hex(email)))
		.all()

describe('claimLoginEmail', () => {
	it(`allows ${DAILY_LOGIN_EMAILS} a day per address, and records nothing once over`, async () => {
		const email = fresh()
		const results = []
		for (let i = 0; i < DAILY_LOGIN_EMAILS + 2; i++) results.push(await claimLoginEmail({ db }, email))
		expect(results).toEqual([true, true, true, true, true, false, false])
		expect(await rowsFor(email)).toHaveLength(DAILY_LOGIN_EMAILS)
	})

	it('counts an address however it is typed, and each address separately', async () => {
		const email = fresh()
		for (let i = 0; i < DAILY_LOGIN_EMAILS; i++)
			await claimLoginEmail({ db }, i % 2 ? ` ${email.toUpperCase()} ` : email)
		expect(await claimLoginEmail({ db }, email)).toBe(false)
		expect(await claimLoginEmail({ db }, fresh())).toBe(true)
	})

	it('stops counting a request after 24 hours, and deletes it', async () => {
		const email = fresh()
		const start = Date.UTC(2026, 11, 1, 9)
		for (let i = 0; i < DAILY_LOGIN_EMAILS; i++) await claimLoginEmail({ db, now: at(start + i * HOUR) }, email)
		expect(await claimLoginEmail({ db, now: at(start + 23 * HOUR) }, email)).toBe(false)
		// The first request (at `start`) is now more than a day old.
		expect(await claimLoginEmail({ db, now: at(start + 24 * HOUR + 1) }, email)).toBe(true)
		expect((await rowsFor(email)).map((r) => r.requestedAt.getTime()).sort()).not.toContain(start)
	})

	it("can't be raced past the cap", async () => {
		const email = fresh()
		const results = await Promise.all(Array.from({ length: 12 }, () => claimLoginEmail({ db }, email)))
		expect(results.filter(Boolean)).toHaveLength(DAILY_LOGIN_EMAILS)
	})

	it('stores a hash of the address, never the address', async () => {
		const email = fresh()
		await claimLoginEmail({ db }, email)
		const all = await db.select().from(loginEmailRequests).all()
		expect(JSON.stringify(all)).not.toContain(email)
		expect(await rowsFor(email)).toHaveLength(1)
	})
})

describe('POST /login with the daily cap', () => {
	afterEach(() => vi.restoreAllMocks())
	const BASE = 'http://localhost:8787'
	const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext
	const login = (email: string) =>
		app.request(
			`${BASE}/login`,
			{
				method: 'POST',
				headers: {
					origin: BASE,
					'content-type': 'application/x-www-form-urlencoded',
					'cf-connecting-ip': '203.0.113.20',
				},
				body: new URLSearchParams({ email, [TURNSTILE_FIELD]: 'solved' }),
			},
			env,
			ctx
		)

	it('refuses the same way whether or not the address has an account', async () => {
		fakeSiteverify()
		const member = emailOf(await createUser(db))
		for (const email of [member, fresh()]) {
			for (let i = 0; i < DAILY_LOGIN_EMAILS; i++) expect((await login(email)).status).toBe(200)
			const refused = await login(email)
			expect(refused.status).toBe(429)
			expect(await refused.text()).toContain('Too many login emails for that address today')
		}
	})
})
