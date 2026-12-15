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
// HTTP checks for the share-link landing page, logged out (the path a new friend takes).
import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import {
	createDrawnPartyOf,
	createPartyWithShareLink,
	emailOf,
	sessionCookie,
	setPartyStatus,
	testDb,
} from '../../../tests/fixtures'

const BASE = 'http://localhost:8787'
const get = (path: string) => exports.default.fetch(new Request(`${BASE}${path}`, { redirect: 'manual' }))

describe('GET /p/:token (logged out)', () => {
	const db = testDb()

	it('shows the party, offers login and sets the join cookie', async () => {
		const { token } = await createPartyWithShareLink(db, 'Family Christmas')
		const res = await get(`/p/${token}`)

		expect(res.status).toBe(200)
		expect(res.headers.get('cache-control')).toBe('no-store')
		const html = await res.text()
		expect(html).toContain('Family Christmas')
		expect(html).toContain(`/login?next=${encodeURIComponent(`/p/${token}`)}`)
		// Plain name on http://localhost; signed, so its value isn't the bare token.
		expect(res.headers.getSetCookie().some((c) => c.startsWith('join=') && c.includes('HttpOnly'))).toBe(true)
	})

	it("says so when the link doesn't work or the party is closed, without a cookie", async () => {
		const bad = await get('/p/not-a-real-token')
		expect(bad.status).toBe(404)
		expect(bad.headers.getSetCookie()).toEqual([])

		const { partyId, token } = await createPartyWithShareLink(db)
		await setPartyStatus(db, partyId, 'locked')
		const closed = await get(`/p/${token}`)
		expect(closed.status).toBe(410)
		expect(closed.headers.getSetCookie()).toEqual([])
	})

	it('sends a logged-out POST to login, coming back to the link', async () => {
		const { token } = await createPartyWithShareLink(db)
		const res = await exports.default.fetch(
			new Request(`${BASE}/p/${token}`, { method: 'POST', headers: { Origin: BASE }, redirect: 'manual' })
		)
		expect(res.status).toBe(302)
		expect(res.headers.get('location')).toBe(`/login?next=${encodeURIComponent(`/p/${token}`)}`)
	})
})

describe('after the draw (HTTP)', () => {
	const db = testDb()

	it('offers leaving, and removal through a confirmation page that explains the takeover', async () => {
		const { owner, partyId, guests } = await createDrawnPartyOf(db, 4)
		const host = await sessionCookie(emailOf(owner))
		const as = (path: string, cookie: string) =>
			exports.default.fetch(new Request(`${BASE}${path}`, { headers: { cookie }, redirect: 'manual' }))

		const partyPage = await (await as(`/parties/${partyId}`, host)).text()
		expect(partyPage).toContain(`href="/parties/${partyId}/members/${guests[0].id}/remove"`)
		expect(partyPage).toContain('popovertarget="leave-dialog"')

		const confirm = await as(`/parties/${partyId}/members/${guests[0].id}/remove`, host)
		expect(confirm.status).toBe(200)
		expect(await confirm.text()).toContain('whoever was buying for them will buy for their recipient instead')

		const guest = await sessionCookie(emailOf(guests[1]))
		expect((await as(`/parties/${partyId}/members/${guests[0].id}/remove`, guest)).status).toBe(403)
		expect(await (await as(`/parties/${partyId}/leave`, guest)).text()).toContain(
			'whoever was buying for you will buy for your recipient instead'
		)
	})
})
