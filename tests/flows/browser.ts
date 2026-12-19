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
// A stand-in for a person with a browser and an inbox, for flow tests (tests/flows/): requests go
// through the whole app (exports.default.fetch), as a browser would send them; emails are read from
// what the console mailer prints, as a developer reads them in `wrangler dev`.
import { exports } from 'cloudflare:workers'
import { expect, vi } from 'vitest'
import { TURNSTILE_FIELD } from '../../src/infrastructure/security/turnstile'
import { STRICT_CSP } from '../../src/presentation/security-headers'

export const BASE = 'http://localhost:8787'

/** A fresh address, so flows never share accounts (or daily login-email caps). */
export const fresh = (label: string) => `${label}-${crypto.randomUUID()}@example.test`

export type Email = { to: string; subject: string; text: string }

/**
 * Every email the app sends while the flow runs. Starts listening when made; undo with
 * vi.restoreAllMocks(). Other console output (the audit log) is dropped.
 */
export class Inbox {
	readonly sent: Email[] = []

	constructor() {
		vi.spyOn(console, 'log').mockImplementation((first: unknown) => {
			if (typeof first !== 'string' || !first.includes('✉️')) return
			const match = /To: (.+)\n.*\n\s*Subject: (.+)\n\n([\s\S]*)/.exec(first)
			if (match) this.sent.push({ to: match[1].trim(), subject: match[2].trim(), text: match[3] })
		})
	}

	/** Everything sent to `address`, oldest first. */
	to(address: string): Email[] {
		return this.sent.filter((e) => e.to === address)
	}

	/** The latest email to `address`; fails the test if there isn't one. */
	latest(address: string): Email {
		const email = this.to(address).at(-1)
		expect(email, `an email to ${address}`).toBeDefined()
		return email!
	}

	/** The first link in the latest email to `address` whose path matches `pattern`, as a path. */
	link(address: string, pattern: RegExp): string {
		const text = this.latest(address).text
		const url = text
			.match(/https?:\/\/[^\s)]+/g)
			?.map((u) => new URL(u))
			.find((u) => pattern.test(u.pathname))
		expect(url, `a link matching ${pattern} in "${text}"`).toBeDefined()
		return url!.pathname + url!.search
	}

	/** The 6-digit code in the latest email to `address`. */
	code(address: string): string {
		const code = /\b(\d{6})\b/.exec(this.latest(address).text)?.[1]
		expect(code, `a code for ${address}`).toBeDefined()
		return code!
	}
}

export type Page = { status: number; path: string; html: string; res: Response }

/**
 * One person's browser: keeps its cookies, follows redirects within the app, and checks every page
 * it gets for the security policy (strict pages carry no script at all).
 */
export class Browser {
	private readonly jar = new Map<string, string>()

	constructor(
		readonly inbox: Inbox,
		readonly email: string
	) {}

	get(path: string): Promise<Page> {
		return this.follow(path, undefined)
	}

	/** Posts a form, as a button press does, and follows where it leads. */
	post(path: string, form: Record<string, string> = {}): Promise<Page> {
		return this.follow(path, form)
	}

	/** Logs in by email: a code and a name for a new account, the emailed link for an existing one. */
	async logIn(name: string, next = '/'): Promise<Page> {
		const page = await this.post('/login', { email: this.email, next, [TURNSTILE_FIELD]: 'solved' })
		if (page.html.includes('name="otp"')) {
			return this.post('/login/verify', { email: this.email, otp: this.inbox.code(this.email), name, next })
		}
		const link = this.inbox.link(this.email, /^\/auth\/continue$/)
		const token = new URL(link, BASE).searchParams.get('token') ?? ''
		await this.get(link) // shows a button; scanners opening the link don't use it up
		return this.post('/auth/continue', { token, next })
	}

	private async follow(path: string, form: Record<string, string> | undefined): Promise<Page> {
		let res = await this.send(path, form)
		while (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
			const to = new URL(res.headers.get('location')!, BASE)
			if (to.origin !== BASE) break // leaving the app (Google): stop there
			path = to.pathname + to.search
			res = await this.send(path, undefined)
		}
		const html = await res.text()
		if (res.headers.get('content-type')?.includes('text/html')) {
			const csp = res.headers.get('content-security-policy')
			expect(csp, `a security policy on ${path}`).toBeTruthy()
			if (csp === STRICT_CSP) expect(html, `no script on ${path}`).not.toContain('<script')
		}
		return { status: res.status, path, html, res }
	}

	private async send(path: string, form: Record<string, string> | undefined): Promise<Response> {
		const headers = new Headers({ origin: BASE })
		if (this.jar.size) headers.set('cookie', [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '))
		const body = form ? new URLSearchParams(form) : undefined
		if (body) headers.set('content-type', 'application/x-www-form-urlencoded')
		const res = await exports.default.fetch(
			new Request(`${BASE}${path}`, { method: form ? 'POST' : 'GET', headers, body, redirect: 'manual' })
		)
		for (const cookie of res.headers.getSetCookie()) this.keep(cookie)
		return res
	}

	private keep(setCookie: string) {
		const [pair, ...attributes] = setCookie.split(';').map((s) => s.trim())
		const at = pair.indexOf('=')
		const name = pair.slice(0, at)
		const expired = attributes.some(
			(a) => /^max-age=(0|-)/i.test(a) || (/^expires=/i.test(a) && Date.parse(a.slice(8)) < Date.now())
		)
		if (expired) this.jar.delete(name)
		else this.jar.set(name, pair.slice(at + 1))
	}
}

/** The text of the first element matching `pattern`'s capture group, tags dropped. */
export const textIn = (html: string, pattern: RegExp) =>
	pattern
		.exec(html)?.[1]
		?.replaceAll(/<[^>]+>/g, '')
		.trim()
