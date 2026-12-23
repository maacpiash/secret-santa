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
// Our own signed cookies (Better Auth manages its session cookie itself).
// On https they use the __Host- prefix: Secure, Path=/, and no Domain — so only this exact
// host can set or read them. Plain names on http://localhost, where Secure cookies can't be relied on.
import type { Context } from 'hono'
import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie'
import { parseSigned } from 'hono/utils/cookie'
import type { JoinContext, PartyId } from '../domain/types'
import type { AppEnv } from './app-env'

type Ctx = Context<AppEnv>

const isHttps = (url: string) => new URL(url).protocol === 'https:'
const cookieName = (name: string, https: boolean) => (https ? `__Host-${name}` : name)

async function setCookie(c: Ctx, name: string, value: string, maxAge: number) {
	const base = { httpOnly: true, sameSite: 'Lax' as const, maxAge }
	if (isHttps(c.req.url)) await setSignedCookie(c, name, value, c.env.COOKIE_SECRET, { ...base, prefix: 'host' })
	else await setSignedCookie(c, name, value, c.env.COOKIE_SECRET, { ...base, path: '/' })
}

async function getCookie(c: Ctx, name: string): Promise<string | null> {
	const https = isHttps(c.req.url)
	const value = https
		? await getSignedCookie(c, c.env.COOKIE_SECRET, name, 'host')
		: await getSignedCookie(c, c.env.COOKIE_SECRET, name)
	return typeof value === 'string' ? value : null
}

function clearCookie(c: Ctx, name: string) {
	if (isHttps(c.req.url)) deleteCookie(c, name, { prefix: 'host' })
	else deleteCookie(c, name, { path: '/' })
}

// ─── Sign-up code ↔ browser binding ────────────────────────────────────────
// Set when a sign-up code is requested; checked when it's entered. A stranger who
// receives the code through a mistyped address doesn't have this cookie.

const CODE = 'code_for'

export const bindCodeToBrowser = (c: Ctx, email: string) => setCookie(c, CODE, email, 5 * 60)
export const getCodeBinding = (c: Ctx) => getCookie(c, CODE)
export const clearCodeBinding = (c: Ctx) => clearCookie(c, CODE)

// ─── Where the login link went ─────────────────────────────────────────────
// POST /login redirects to GET /login/sent, which names the address from here, so refreshing the
// page doesn't send the form (and another email) again. Short-lived, and cleared on logging in, so
// on a shared computer the page doesn't keep naming the address.

const SENT = 'link_sent_to'

export const rememberLinkSentTo = (c: Ctx, email: string) => setCookie(c, SENT, email, 5 * 60)
export const getLinkSentTo = (c: Ctx) => getCookie(c, SENT)
export const clearLinkSentTo = (c: Ctx) => clearCookie(c, SENT)

// ─── A share link just made ────────────────────────────────────────────────
// Only the hash is stored, so the raw token exists only between making it and showing it once.
// Carried across the redirect here instead of in the URL (history, logs); the party page takes
// it the first time it loads, so a refresh shows nothing and can't make another link.

const NEW_SHARE_LINK = 'new_share_link'

export const keepNewShareLink = (c: Ctx, partyId: PartyId, token: string) =>
	setCookie(c, NEW_SHARE_LINK, JSON.stringify({ partyId, token }), 60)

/** The token made for this party, if there is one; cleared once read. */
export async function takeNewShareLink(c: Ctx, partyId: PartyId): Promise<string | null> {
	const raw = await getCookie(c, NEW_SHARE_LINK)
	if (!raw) return null
	try {
		const v: unknown = JSON.parse(raw)
		if (typeof v !== 'object' || v === null || !('partyId' in v) || !('token' in v)) return null
		if (v.partyId !== partyId || typeof v.token !== 'string') return null
		clearCookie(c, NEW_SHARE_LINK)
		return v.token
	} catch {
		return null
	}
}

// ─── Join context ──────────────────────────────────────────────────────────
// Set when someone opens a share link or invite link, so sign-up (code or Google)
// knows they arrived through one.

const JOIN = 'join'

export const setJoinContext = (c: Ctx, join: JoinContext) => setCookie(c, JOIN, JSON.stringify(join), 24 * 60 * 60)
export const clearJoinContext = (c: Ctx) => clearCookie(c, JOIN)

export async function getJoinContext(c: Ctx): Promise<JoinContext | null> {
	return parseJoin(await getCookie(c, JOIN))
}

/** For code that only has request headers (Better Auth's sign-up hook). */
export async function readJoinContext(headers: Headers, url: string, secret: string): Promise<JoinContext | null> {
	const name = cookieName(JOIN, isHttps(url))
	const cookies = await parseSigned(headers.get('cookie') ?? '', secret, name)
	const value = cookies[name]
	return parseJoin(typeof value === 'string' ? value : null)
}

function parseJoin(raw: string | null): JoinContext | null {
	if (!raw) return null
	try {
		const v: unknown = JSON.parse(raw)
		if (typeof v !== 'object' || v === null || !('kind' in v) || !('token' in v)) return null
		const { kind, token } = v
		// A fresh object: nothing but the two fields leaves here, whatever the cookie held.
		return (kind === 'link' || kind === 'invite') && typeof token === 'string' ? { kind, token } : null
	} catch {
		return null
	}
}
