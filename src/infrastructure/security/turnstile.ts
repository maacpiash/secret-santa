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
// Cloudflare Turnstile's server-side check. The widget on the login form puts a single-use token
// in the `cf-turnstile-response` field; only siteverify can say whether it's real.
export const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
export const TURNSTILE_FIELD = 'cf-turnstile-response'

/**
 * Where to send the check: Cloudflare's siteverify, unless `override` (TURNSTILE_SITEVERIFY_URL)
 * is a fake on this machine, which end-to-end tests run (tests/e2e/). Anything else is ignored, so
 * a deployed Worker only ever asks Cloudflare: it couldn't reach this machine anyway.
 */
export function siteverifyUrl(override: string | undefined): string {
	if (!override) return SITEVERIFY_URL
	try {
		const url = new URL(override)
		const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
		if (local && url.protocol === 'http:') return url.href
	} catch {
		// Not a URL at all: ignored, like any other value that isn't a local one.
	}
	console.warn('TURNSTILE_SITEVERIFY_URL ignored: only a http://localhost URL can stand in for Cloudflare')
	return SITEVERIFY_URL
}

export type TurnstileCheck = {
	secret: string
	token: string
	/** The visitor's IP (cf-connecting-ip), if known. */
	remoteIp: string | undefined
	/** The hostname the widget must have been solved on: this deployment's own. */
	hostname: string
	/** The widget's `data-action`, so a token from another form can't be reused here. */
	action: string
	/** TURNSTILE_SITEVERIFY_URL: empty except in end-to-end tests (siteverifyUrl). */
	siteverifyOverride?: string
}

/**
 * True only if Cloudflare confirms the token was solved on `hostname` for `action`.
 * Fails closed: a missing token, a refusal, an error or a timeout are all false.
 */
export async function verifyTurnstile({
	secret,
	token,
	remoteIp,
	hostname,
	action,
	siteverifyOverride,
}: TurnstileCheck): Promise<boolean> {
	if (!token || token.length > 2048) return false
	try {
		const body = new URLSearchParams({ secret, response: token })
		if (remoteIp) body.set('remoteip', remoteIp)
		const res = await fetch(siteverifyUrl(siteverifyOverride), {
			method: 'POST',
			body,
			signal: AbortSignal.timeout(10_000),
		})
		if (!res.ok) throw new Error(`siteverify answered ${res.status}`)
		const result = await res.json<{
			success?: unknown
			hostname?: unknown
			action?: unknown
			'error-codes'?: unknown
		}>()
		if (result.success === true && result.hostname === hostname && result.action === action) return true
		// Never log the token itself.
		console.warn('Turnstile refused', {
			errors: result['error-codes'],
			hostname: result.hostname,
			action: result.action,
		})
		return false
	} catch (err) {
		console.error('Turnstile siteverify failed', err)
		return false
	}
}
