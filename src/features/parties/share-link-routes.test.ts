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
// Making a share link over HTTP: a redirect to the party page, which shows the link once, so
// refreshing it neither shows the link again nor makes another one.
import { exports } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { cookiesFrom, joinCookies } from '../../../tests/fake-google'
import { createPartyOf, emailOf, sessionCookie, testDb } from '../../../tests/fixtures'
import type { PartyId } from '../../domain/types'
import { parties } from '../../infrastructure/data/schema'
import { sha256Hex } from '../../infrastructure/security/tokens'

const BASE = 'http://localhost:8787'

function request(path: string, opts: { cookie: string; form?: Record<string, string> }) {
	const headers = new Headers({ origin: BASE, cookie: opts.cookie })
	const body = opts.form ? new URLSearchParams(opts.form) : undefined
	return exports.default.fetch(
		new Request(`${BASE}${path}`, { method: body ? 'POST' : 'GET', headers, body, redirect: 'manual' })
	)
}

const shownLink = (html: string) => /value="(http:\/\/localhost:8787\/p\/[A-Za-z0-9_-]+)"/.exec(html)?.[1]

describe('making a share link', () => {
	const db = testDb()
	const storedHash = async (partyId: PartyId) =>
		(await db.select({ h: parties.joinTokenHash }).from(parties).where(eq(parties.id, partyId)).get())?.h

	async function party() {
		const p = await createPartyOf(db, 3)
		return { ...p, host: await sessionCookie(emailOf(p.owner)), guest: await sessionCookie(emailOf(p.guests[0])) }
	}

	it('redirects to the party page, which shows the new link once', async () => {
		const { partyId, host } = await party()
		const made = await request(`/parties/${partyId}/share-link`, { cookie: host, form: {} })
		expect(made.status).toBe(303)
		expect(made.headers.get('location')).toBe(`/parties/${partyId}`)
		expect(made.headers.get('location')).not.toContain('/p/') // the token stays out of URLs

		const withLink = joinCookies(host, cookiesFrom(made))
		const page = await request(`/parties/${partyId}`, { cookie: withLink })
		expect(page.headers.get('cache-control')).toBe('no-store')
		const link = shownLink(await page.text())
		expect(link).toBeDefined()
		expect(await storedHash(partyId)).toBe(await sha256Hex(new URL(link!).pathname.slice(3)))

		// The page cleared the cookie: a refresh shows the link is on, but not the link.
		const cleared = cookiesFrom(page).find(c => c.startsWith('new_share_link='))
		expect(cleared).toBe('new_share_link=')
		const refreshed = await (await request(`/parties/${partyId}`, { cookie: host })).text()
		expect(shownLink(refreshed)).toBeUndefined()
		expect(refreshed).toContain('The share link is on.')
	})

	it('shows the link only on its own party, and not once it has been turned off', async () => {
		const { partyId, host } = await party()
		const other = await createPartyOf(db, 3)
		const otherHost = await sessionCookie(emailOf(other.owner))
		const made = await request(`/parties/${partyId}/share-link`, { cookie: host, form: {} })
		const carried = cookiesFrom(made)

		const elsewhere = await request(`/parties/${other.partyId}`, { cookie: joinCookies(otherHost, carried) })
		expect(shownLink(await elsewhere.text())).toBeUndefined()

		await request(`/parties/${partyId}/share-link/disable`, { cookie: host, form: {} })
		const off = await request(`/parties/${partyId}`, { cookie: joinCookies(host, carried) })
		expect(shownLink(await off.text())).toBeUndefined()
	})

	it('shows guests nothing, even with the cookie', async () => {
		const { partyId, host, guest } = await party()
		const made = await request(`/parties/${partyId}/share-link`, { cookie: host, form: {} })
		expect(made.status).toBe(303)
		const page = await request(`/parties/${partyId}`, { cookie: joinCookies(guest, cookiesFrom(made)) })
		expect(shownLink(await page.text())).toBeUndefined()
		expect((await request(`/parties/${partyId}/share-link`, { cookie: guest, form: {} })).status).toBe(403)
	})
})
