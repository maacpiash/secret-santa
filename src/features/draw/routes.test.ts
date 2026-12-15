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
// The whole draw over HTTP: a host locks and draws from the party page, and each person sees
// only their own recipient, on its own page.
import { exports } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { addMember, createPartyOf, emailOf, sessionCookie, testDb } from '../../../tests/fixtures'
import { user } from '../../infrastructure/data/auth-schema'
import { assignments, parties } from '../../infrastructure/data/schema'

const BASE = 'http://localhost:8787'
const get = (path: string, cookie: string) =>
	exports.default.fetch(new Request(`${BASE}${path}`, { headers: { cookie }, redirect: 'manual' }))
const post = (path: string, cookie: string) =>
	exports.default.fetch(
		new Request(`${BASE}${path}`, { method: 'POST', headers: { cookie, origin: BASE }, redirect: 'manual' })
	)

describe('lock, draw and reveal', () => {
	const db = testDb()

	it('a host locks and draws; each guest sees only their own recipient', async () => {
		const { owner, partyId, guests } = await createPartyOf(db, 4)
		const host = await sessionCookie(emailOf(owner))

		expect(await (await get(`/parties/${partyId}`, host)).text()).toContain(`action="/parties/${partyId}/lock"`)
		expect((await post(`/parties/${partyId}/lock`, host)).status).toBe(303)

		const lockedPage = await (await get(`/parties/${partyId}`, host)).text()
		expect(lockedPage).toContain('popovertarget="draw-dialog"')
		expect(lockedPage).toContain(`href="/parties/${partyId}/draw"`) // without the Popover API
		expect((await get(`/parties/${partyId}/draw`, host)).status).toBe(200)

		expect((await post(`/parties/${partyId}/draw`, host)).status).toBe(303)
		expect(
			(await db.select({ status: parties.status }).from(parties).where(eq(parties.id, partyId)).get())?.status
		).toBe('drawn')
		expect((await post(`/parties/${partyId}/draw`, host)).status).toBe(303) // a second click: already done

		const names = ['Olive Owner', 'Guest 1', 'Guest 2', 'Guest 3']
		const guest = guests[0]
		const cookie = await sessionCookie(emailOf(guest))
		const mine = await db
			.select({ name: user.name })
			.from(assignments)
			.innerJoin(user, eq(user.id, assignments.recipientId))
			.where(eq(assignments.giverId, guest.id))
			.get()

		const partyPage = await (await get(`/parties/${partyId}`, cookie)).text()
		expect(partyPage).toContain(`href="/parties/${partyId}/recipient"`)
		expect(partyPage).not.toContain(mine!.name) // not on the party page: only on its own

		const res = await get(`/parties/${partyId}/recipient`, cookie)
		expect(res.status).toBe(200)
		expect(res.headers.get('cache-control')).toBe('no-store')
		const html = await res.text()
		expect(html).toContain(`<p class="recipient">${mine!.name}</p>`)
		for (const name of names.filter((n) => n !== mine!.name && n !== 'Guest 1')) expect(html).not.toContain(name)
	})

	it('keeps guests away from the host controls, and the draw from an open party', async () => {
		const { owner, partyId, guests } = await createPartyOf(db, 3)
		const guest = await sessionCookie(emailOf(guests[0]))
		expect((await post(`/parties/${partyId}/lock`, guest)).status).toBe(403)

		const host = await sessionCookie(emailOf(owner))
		expect((await post(`/parties/${partyId}/draw`, host)).status).toBe(409)
		expect((await get(`/parties/${partyId}/recipient`, host)).status).toBe(409)
	})

	it("won't lock while someone is waiting, and says so on the party page", async () => {
		const { owner, partyId } = await createPartyOf(db, 3)
		await addMember(db, partyId, { status: 'pending' })
		const host = await sessionCookie(emailOf(owner))
		expect(await (await get(`/parties/${partyId}`, host)).text()).toContain(
			'Approve or decline everyone waiting to join first.'
		)
		expect((await post(`/parties/${partyId}/lock`, host)).status).toBe(409)
	})

	it("doesn't reveal a party's draw to someone outside it", async () => {
		const { partyId } = await createPartyOf(db, 3)
		const stranger = await sessionCookie(`stranger-${crypto.randomUUID()}@example.test`)
		expect((await get(`/parties/${partyId}/recipient`, stranger)).status).toBe(404)
		expect((await post(`/parties/${partyId}/draw`, stranger)).status).toBe(404)
	})
})

describe("who can't draw whom (HTTP)", () => {
	const db = testDb()

	it('hosts add and remove pairs from their page; guests get nowhere near it', async () => {
		const { owner, partyId, guests } = await createPartyOf(db, 4)
		const host = await sessionCookie(emailOf(owner))
		const base = `/parties/${partyId}/exclusions`
		expect(await (await get(`/parties/${partyId}`, host)).text()).toContain(`href="${base}"`)

		const form = (a: string, b: string) => new URLSearchParams({ a, b })
		const send = (path: string, cookie: string, body: URLSearchParams) =>
			exports.default.fetch(
				new Request(`${BASE}${path}`, {
					method: 'POST',
					headers: { cookie, origin: BASE, 'content-type': 'application/x-www-form-urlencoded' },
					body,
					redirect: 'manual',
				})
			)

		expect((await send(base, host, form(guests[0].id, guests[1].id))).status).toBe(303)
		const page = await (await get(base, host)).text()
		expect(page).toMatch(/Guest [12] and Guest [12]/)
		expect((await send(base, host, form(guests[0].id, guests[0].id))).status).toBe(400)

		const guest = await sessionCookie(emailOf(guests[2]))
		expect((await get(base, guest)).status).toBe(403)
		expect((await send(base, guest, form(guests[2].id, owner.id))).status).toBe(403)
		expect(await (await get(`/parties/${partyId}`, guest)).text()).not.toContain(base)

		expect((await send(`${base}/remove`, host, form(guests[1].id, guests[0].id))).status).toBe(303)
		expect(await (await get(base, host)).text()).toContain('Nobody yet')
	})
})
