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
import type { Context } from 'hono'

const SAME_SITE = new URL('https://same-site.invalid')
/** Our longest real paths (an invite link, a party's invites page) are well under 100 characters. */
export const MAX_NEXT_LENGTH = 512

/**
 * Only same-site paths: blocks open redirects like `//evil.com`, `https://evil.com` and `/\tevil.com`.
 * Parses `next` the way a browser will (which drops tabs and newlines and reads `\` as `/`), keeps it
 * only if it stays on this site, and returns the parsed path, so what we redirect to is what we checked.
 */
export function safeNext(next: unknown, fallback = '/'): string {
	if (typeof next !== 'string' || !next.startsWith('/') || next.length > MAX_NEXT_LENGTH) return fallback
	try {
		const url = new URL(next, SAME_SITE)
		return url.origin === SAME_SITE.origin ? url.pathname + url.search + url.hash : fallback
	} catch {
		return fallback
	}
}

/** Copies Set-Cookie headers from a Better Auth response (session cookie, OAuth state) onto ours. */
export function forwardCookies(from: Response, c: Context) {
	for (const cookie of from.headers.getSetCookie()) c.header('set-cookie', cookie, { append: true })
}

export const formString = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

// No whitespace or control characters, and none of the characters that mean something in a mail
// header (<>()[]\,;:"), so an address can only ever be one plain address.
const EMAIL = /^[^\s\p{Cc}@<>()[\]\\,;:"]{1,64}@(?:[^\s\p{Cc}@<>()[\]\\,;:".]+\.)+[^\s\p{Cc}@<>()[\]\\,;:".]+$/u

/**
 * A plausible single address: `local@domain.tld`, at most 254 characters, local part at most 64.
 * No ReDoS: domain labels can't contain the dot between them, so there's one way to match, and the
 * length is capped first.
 */
export const looksLikeEmail = (value: string) => value.length <= 254 && EMAIL.test(value) // nosemgrep: detect-redos
