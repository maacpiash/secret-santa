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
// The strict Content-Security-Policy on every kind of response, and the pages it has to allow:
// they must have no scripts or inline styles, or the browser would block them. The new/edit party
// form, which allows its own inline script by nonce, is tested here too; the login page, which
// allows Turnstile's script, is tested in features/auth/login-turnstile.test.ts.
import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { addMember, createPartyWithShareLink, createUser, emailOf, sessionCookie, testDb } from '../../tests/fixtures'
import { sendingDomain } from '../infrastructure/email'
import { inlineScriptCsp, STRICT_CSP } from './security-headers'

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

describe('Content-Security-Policy', () => {
	const db = testDb()

	it('is the strict policy', () => {
		expect(STRICT_CSP).toBe(
			"default-src 'none'; script-src 'none'; style-src 'self'; img-src 'self'; form-action 'self' https://accounts.google.com; " +
				"base-uri 'none'; frame-ancestors 'none'"
		)
	})

	it('comes with HSTS, nosniff, no referrer and a Permissions-Policy that switches off unused features', async () => {
		const res = await request('/auth/continue?token=x')
		expect(res.headers.get('strict-transport-security')).toBe('max-age=15552000; includeSubDomains')
		expect(res.headers.get('x-content-type-options')).toBe('nosniff')
		expect(res.headers.get('referrer-policy')).toBe('no-referrer')
		const policy = res.headers.get('permissions-policy') ?? ''
		for (const feature of ['camera', 'microphone', 'geolocation', 'payment', 'usb', 'browsing-topics']) {
			expect(policy).toContain(`${feature}=()`)
		}
		// Left alone: passkeys (later) and what Turnstile may use.
		expect(policy).not.toMatch(/publickey-credentials|private-state-token|trust-token/)
	})

	it('is on pages, error pages, redirects and 404s', async () => {
		const responses = [
			await request('/auth/continue?token=x'),
			await request('/auth/continue', { form: { token: 'not-a-real-token' } }),
			await request('/parties'), // redirect to /login
			await request('/no-such-page'),
			await request('/api/auth/get-session'),
		]
		expect(responses.map(r => r.status)).toEqual([200, 400, 302, 404, 404])
		for (const res of responses) expect(res.headers.get('content-security-policy')).toBe(STRICT_CSP)
	})

	it('allows everything the pages use: no scripts or inline styles, and the stylesheet from this site', async () => {
		const { owner, partyId, token } = await createPartyWithShareLink(db)
		const guest = await addMember(db, partyId)
		const ownerCookie = await sessionCookie(emailOf(owner))
		const guestCookie = await sessionCookie(emailOf(guest))
		const pages = [
			[`/p/${token}`],
			['/', ownerCookie],
			[`/parties/${partyId}`, ownerCookie],
			[`/parties/${partyId}/invites`, ownerCookie],
			[`/parties/${partyId}`, guestCookie],
			[`/parties/${partyId}/leave`, guestCookie],
			['/account', ownerCookie],
			['/account/delete', ownerCookie],
		] as const

		for (const [path, cookie] of pages) {
			const res = await request(path, { cookie })
			expect(res.status, path).toBe(200)
			expect(res.headers.get('content-security-policy'), path).toBe(STRICT_CSP)
			const html = await res.text()
			expect(html, path).toContain('<link rel="stylesheet" href="/styles.css"/>')
			expect(html, path).not.toMatch(/<script|<style|\sstyle=|\son[a-z]+=/i)
		}
	})

	describe('on the new and edit party forms', () => {
		const formPages = async () => {
			const { owner, partyId } = await createPartyWithShareLink(db)
			const ownerCookie = await sessionCookie(emailOf(owner))
			return [
				{ path: '/parties/new', cookie: ownerCookie },
				{ path: `/parties/${partyId}/edit`, cookie: ownerCookie },
				// A failed submit shows the form again, with the same policy.
				{ path: '/parties', cookie: ownerCookie, form: { name: '', budget: '', swapDate: '', emailName: '' } },
				{
					path: `/parties/${partyId}`,
					cookie: ownerCookie,
					form: { name: '', budget: '', swapDate: '', emailName: '' },
				},
			]
		}

		it('allows only the page’s own inline script, by a nonce fresh for each response', async () => {
			const nonces = new Set<string>()
			for (const { path, cookie, form } of await formPages()) {
				const res = await request(path, { cookie, form })
				expect(res.status, path).toBe(form ? 400 : 200)
				const html = await res.text()
				const scripts = html.match(/<script[^>]*>/g) ?? []
				expect(scripts, path).toHaveLength(1)
				const nonce = scripts[0]?.match(/^<script nonce="([^"]+)">$/)?.[1]
				expect(nonce, path).toMatch(/^[A-Za-z0-9+/]{22}==$/)
				expect(res.headers.get('content-security-policy'), path).toBe(inlineScriptCsp(nonce!))
				expect(res.headers.get('content-security-policy'), path).toContain(`script-src 'nonce-${nonce}'; `)
				expect(html, path).not.toMatch(/<style|\sstyle=|\son[a-z]+=/i)
				nonces.add(nonce!)
			}
			expect(nonces.size).toBe(4)
		})

		it('shows the address party emails will come from, under the field', async () => {
			const owner = await createUser(db, 'organiser')
			const cookie = await sessionCookie(emailOf(owner))
			const domain = sendingDomain(env)
			const shown = async (form: Record<string, string>) => {
				const html = await (
					await request('/parties', {
						cookie,
						form: { name: '', budget: 'oops', swapDate: '', emailName: '', ...form },
					})
				).text()
				return html.match(/<strong class="email-address">(.*?)<\/strong>/s)?.[1]?.replaceAll(/<[^>]+>/g, '')
			}
			expect(await shown({ name: 'Noël at Mum’s' })).toBe(`noel-at-mum-s@${domain}`)
			expect(await shown({ name: 'Anything', emailName: 'SydGang' })).toBe(`sydgang@${domain}`)
		})
	})
})
