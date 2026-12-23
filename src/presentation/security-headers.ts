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
// Security headers: the Content-Security-Policy, and (at the bottom) Hono's defaults plus a
// Permissions-Policy. Pages have no inline styles, and almost none have scripts, so by default a
// page allows no scripts at all, and styles and images only from this site (public/styles.css, and
// public/favicon.ico: Firefox checks a favicon against img-src). Three kinds of
// page set their own policy, each allowing scripts only by a nonce fresh for that response: the
// login form (turnstileCsp: Turnstile's script and iframe), the new/edit party form
// (inlineScriptCsp: its own small inline script), and the party message editor (editorCsp: Trix,
// and fetching its preview from this site).
import type { MiddlewareHandler } from 'hono'
import { secureHeaders } from 'hono/secure-headers'

type Directives = Record<string, string[]>

const STRICT: Directives = {
	'default-src': ["'none'"],
	'script-src': ["'none'"],
	'style-src': ["'self'"],
	'img-src': ["'self'"],
	// Browsers also check form-action on the redirect that follows a POST. "Log in with Google"
	// and "Link Google" POST to us and we redirect to Google's consent page.
	'form-action': ["'self'", 'https://accounts.google.com'],
	'base-uri': ["'none'"],
	'frame-ancestors': ["'none'"],
}

const serialize = (directives: Directives) =>
	Object.entries(directives)
		.map(([name, values]) => [name, ...values].join(' '))
		.join('; ')

export const STRICT_CSP = serialize(STRICT)

/** For a page with the Turnstile widget: its script (by nonce, plus what that script loads) and its iframe. */
export const turnstileCsp = (nonce: string) =>
	serialize({
		...STRICT,
		'script-src': [`'nonce-${nonce}'`, "'strict-dynamic'"],
		'frame-src': ['https://challenges.cloudflare.com'],
	})

/** For a page with a small inline script of our own: that script only, by its nonce. */
export const inlineScriptCsp = (nonce: string) => serialize({ ...STRICT, 'script-src': [`'nonce-${nonce}'`] })

/**
 * For the party message editor: its scripts (Trix and ours, both files from this site, in
 * public/) by nonce, and the <style> elements Trix adds for its own basics, by the same nonce
 * (Trix reads it from `<meta name="trix-csp-nonce">`). Still no inline style attributes. Our
 * script fetches its Preview from this site, and nowhere else.
 */
export const editorCsp = (nonce: string) =>
	serialize({
		...STRICT,
		'script-src': [`'nonce-${nonce}'`],
		'style-src': ["'self'", `'nonce-${nonce}'`],
		'connect-src': ["'self'"],
	})

/** A fresh, unguessable nonce for one response. */
export function newNonce(): string {
	return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
}

/** Sets the strict policy on every response that hasn't set its own. */
export const contentSecurityPolicy: MiddlewareHandler = async (c, next) => {
	await next()
	if (!c.res.headers.has('Content-Security-Policy')) c.res.headers.set('Content-Security-Policy', STRICT_CSP)
}

/**
 * Hono's defaults (HSTS, nosniff, Referrer-Policy: no-referrer, X-Frame-Options, ...) plus a
 * Permissions-Policy that switches off powerful features the app never uses, for this page and
 * anything it embeds (Turnstile's iframe). Passkey (publickey-credentials-*) and Turnstile's
 * private-state-token features are left alone.
 */
export const baseSecurityHeaders = secureHeaders({
	permissionsPolicy: {
		accelerometer: [],
		ambientLightSensor: [],
		autoplay: [],
		battery: [],
		bluetooth: [],
		browsingTopics: [],
		camera: [],
		displayCapture: [],
		geolocation: [],
		gyroscope: [],
		hid: [],
		idleDetection: [],
		magnetometer: [],
		microphone: [],
		midi: [],
		payment: [],
		screenWakeLock: [],
		serial: [],
		usb: [],
		xrSpatialTracking: [],
	},
})
