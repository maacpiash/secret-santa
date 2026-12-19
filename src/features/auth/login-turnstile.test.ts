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
// Turnstile on the login form: the widget and the policy that lets its script run, and the
// server-side check in POST /login. Siteverify is faked (tests/fixtures.ts); the test deployment's
// hostname is localhost (BETTER_AUTH_URL in vitest.config.ts).
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createUser, emailOf, fakeSiteverify, formBody, TURNSTILE_PASS, testDb } from '../../../tests/fixtures'
import app from '../../index'
import { SITEVERIFY_URL, TURNSTILE_FIELD } from '../../infrastructure/security/turnstile'
import { STRICT_CSP, turnstileCsp } from '../../presentation/security-headers'

const BASE = 'http://localhost:8787'
const IP = '203.0.113.9'
const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext

function request(path: string, form?: Record<string, string>, bindings: Record<string, unknown> = {}) {
	const headers = new Headers({ origin: BASE, 'cf-connecting-ip': IP })
	const body = form ? new URLSearchParams(form) : undefined
	if (body) headers.set('content-type', 'application/x-www-form-urlencoded')
	return app.request(
		`${BASE}${path}`,
		{ method: body ? 'POST' : 'GET', headers, body, redirect: 'manual' },
		{ ...env, ...bindings },
		ctx
	)
}

/** The page's script tags, and the nonce the policy allows. */
async function scriptsAndPolicy(res: Response) {
	const html = await res.text()
	return { html, scripts: html.match(/<script[^>]*>/g) ?? [], csp: res.headers.get('content-security-policy') }
}

const siteverifyCalls = (spy: ReturnType<typeof fakeSiteverify>) =>
	spy.mock.calls.filter(([input]) => String(input instanceof Request ? input.url : input) === SITEVERIFY_URL)

afterEach(() => vi.restoreAllMocks())

describe('the login page', () => {
	it('shows the widget in the email form, and allows only its script, by a nonce fresh for each response', async () => {
		const { html, scripts, csp } = await scriptsAndPolicy(await request('/login'))
		expect(html).toMatch(
			/<form method="post" action="\/login">[\s\S]*class="cf-turnstile" data-sitekey="test-turnstile-site-key" data-action="login"[\s\S]*<\/form>/
		)
		expect(scripts).toHaveLength(1)
		const nonce = scripts[0]?.match(
			/^<script src="https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js" nonce="([^"]+)"/
		)?.[1]
		expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/)
		expect(csp).toBe(turnstileCsp(nonce!))
		expect(csp).toContain(`script-src 'nonce-${nonce}' 'strict-dynamic'; `)
		expect(csp).toContain('frame-src https://challenges.cloudflare.com')

		const again = await scriptsAndPolicy(await request('/login'))
		expect(again.csp).not.toBe(csp)
	})

	it('keeps the widget and its policy when the form comes back with an error', async () => {
		fakeSiteverify(() => ({ success: false, 'error-codes': ['invalid-input-response'] }))
		const responses = [
			await request('/login', { email: 'not an email' }),
			await request('/login', { email: 'someone@example.test', [TURNSTILE_FIELD]: 'bad' }),
			await request('/login/verify', { email: 'someone@example.test', otp: '123456', name: 'A' }), // no code cookie
		]
		expect(responses.map((r) => r.status)).toEqual([400, 403, 400])
		for (const res of responses) {
			const { html, scripts, csp } = await scriptsAndPolicy(res)
			expect(html).toContain('class="cf-turnstile"')
			const nonce = scripts[0]?.match(/nonce="([^"]+)"/)?.[1]
			expect(csp).toBe(turnstileCsp(nonce!))
		}
	})

	it('is the only page with the looser policy', async () => {
		const res = await request('/auth/continue?token=x')
		expect(res.headers.get('content-security-policy')).toBe(STRICT_CSP)
	})
})

describe('POST /login checks the Turnstile token', () => {
	const db = testDb()
	const refused = 'confirm you' // "We couldn't confirm you're not a bot", as escaped in HTML

	it('lets a solved check through, and sends siteverify the token and the visitor IP', async () => {
		const spy = fakeSiteverify()
		const me = await createUser(db)
		const res = await request('/login', { email: emailOf(me), [TURNSTILE_FIELD]: 'solved-token' })
		expect(res.status).toBe(200)
		expect(await res.text()).toContain('sent a login link to')

		const calls = siteverifyCalls(spy)
		expect(calls).toHaveLength(1)
		const sent = formBody(calls[0][1])
		expect(Object.fromEntries(sent)).toEqual({
			secret: 'test-turnstile-secret',
			response: 'solved-token',
			remoteip: IP,
		})
	})

	it('asks the fake siteverify that TURNSTILE_SITEVERIFY_URL names on this machine (end-to-end tests)', async () => {
		const fake = 'http://localhost:8789/siteverify'
		const realFetch = globalThis.fetch
		const asked: string[] = []
		vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
			const url = String(input instanceof Request ? input.url : input)
			if (url !== fake && url !== SITEVERIFY_URL) return realFetch(input, init)
			asked.push(url)
			return Response.json(TURNSTILE_PASS)
		})
		const me = await createUser(db)
		const form = { email: emailOf(me), [TURNSTILE_FIELD]: 'solved-token' }
		const res = await request('/login', form, { TURNSTILE_SITEVERIFY_URL: fake })
		expect(res.status).toBe(200)
		await request('/login', form, { TURNSTILE_SITEVERIFY_URL: 'https://evil.test/siteverify' }) // ignored
		expect(asked).toEqual([fake, SITEVERIFY_URL])
	})

	it('refuses a form without a token, without asking siteverify', async () => {
		const spy = fakeSiteverify()
		const res = await request('/login', { email: 'someone@example.test' })
		expect(res.status).toBe(403)
		expect(await res.text()).toContain(refused)
		expect(siteverifyCalls(spy)).toEqual([])
	})

	it.each([
		['siteverify says no', { success: false, 'error-codes': ['timeout-or-duplicate'] }],
		['the token was solved on another site', { ...TURNSTILE_PASS, hostname: 'santa.ahadchowdhury.com' }],
		['the token was solved on another form', { ...TURNSTILE_PASS, action: 'signup' }],
		['siteverify gives no action (a test key)', { success: true, hostname: 'localhost' }],
		['siteverify errors', new Response('oops', { status: 500 })],
		['siteverify answers with something other than JSON', new Response('<html>', { status: 200 })],
	])('refuses the login when %s', async (_, answer) => {
		fakeSiteverify(() => answer)
		const res = await request('/login', { email: 'someone@example.test', [TURNSTILE_FIELD]: 'some-token' })
		expect(res.status).toBe(403)
		expect(await res.text()).toContain(refused)
	})

	it("refuses the login when siteverify can't be reached", async () => {
		const realFetch = globalThis.fetch
		vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) =>
			(input instanceof Request ? input.url : String(input)) === SITEVERIFY_URL
				? Promise.reject(new TypeError('network down'))
				: realFetch(input, init)
		)
		const res = await request('/login', { email: 'someone@example.test', [TURNSTILE_FIELD]: 'some-token' })
		expect(res.status).toBe(403)
	})

	it("checks before the per-address limit, so a bot can't use up someone's login emails", async () => {
		fakeSiteverify(() => ({ success: false, 'error-codes': ['invalid-input-response'] }))
		const counted: string[] = []
		const byEmail = { limit: async ({ key }: { key: string }) => (counted.push(key), { success: true }) }
		await request(
			'/login',
			{ email: 'friend@example.test', [TURNSTILE_FIELD]: 'forged' },
			{ LOGIN_EMAIL_LIMITER: byEmail }
		)
		expect(counted).toEqual([])
	})
})
