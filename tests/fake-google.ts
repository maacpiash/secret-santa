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
// A fake Google for HTTP tests, faked at the fetch level (token endpoint and signing keys), so
// sign-in and linking run through Better Auth's real callback. Undo with vi.restoreAllMocks().
import { exports } from 'cloudflare:workers'
import { expect, vi } from 'vitest'

const BASE = 'http://localhost:8787'
const CLIENT_ID = 'test-google-client-id' // vitest.config.ts

/** The `name=value` part of each Set-Cookie on a response. */
export const cookiesFrom = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0])
/** Cookie header values (or lists of them) joined into one `Cookie` header. */
export const joinCookies = (...parts: (string | string[])[]) => parts.flat().filter(Boolean).join('; ')

/** Base64url without padding, as in a JWT. */
export const b64url = (bytes: Uint8Array | string) =>
	btoa(typeof bytes === 'string' ? bytes : String.fromCharCode(...bytes))
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replace(/=+$/, '')

export async function fakeGoogle(profile: { sub: string; email: string; email_verified?: boolean }) {
	const keys = (await crypto.subtle.generateKey(
		{ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
		true,
		['sign', 'verify']
	)) as CryptoKeyPair
	const jwk = {
		...((await crypto.subtle.exportKey('jwk', keys.publicKey)) as JsonWebKey),
		kid: 'test-key',
		alg: 'RS256',
		use: 'sig',
	}
	let nonce: string | undefined

	const idToken = async () => {
		const now = Math.floor(Date.now() / 1000)
		const header = b64url(JSON.stringify({ alg: 'RS256', kid: 'test-key', typ: 'JWT' }))
		const claims = {
			iss: 'https://accounts.google.com',
			aud: CLIENT_ID,
			iat: now,
			exp: now + 3600,
			email_verified: true,
			name: 'Google Name',
			nonce,
			...profile,
		}
		const body = `${header}.${b64url(JSON.stringify(claims))}`
		const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(body))
		return `${body}.${b64url(new Uint8Array(sig))}`
	}

	const realFetch = globalThis.fetch
	vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
		const url = input instanceof Request ? input.url : String(input)
		if (url.startsWith('https://oauth2.googleapis.com/token')) {
			return Response.json({
				access_token: 'access',
				token_type: 'Bearer',
				expires_in: 3600,
				scope: 'openid email profile',
				id_token: await idToken(),
			})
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
		const headers = new Headers({ cookie: joinCookies(cookie, cookiesFrom(toGoogle)) })
		return exports.default.fetch(new Request(`${BASE}${callback}`, { headers, redirect: 'manual' }))
	}
}
