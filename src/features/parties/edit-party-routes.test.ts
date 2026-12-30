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
// Editing a party over HTTP once names are drawn: only the budget and swap date can change, and
// everyone sees the new ones (the party page, the reveal page).
import { exports } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { createDrawnPartyOf, createPartyOf, createUser, emailOf, sessionCookie, testDb } from '../../../tests/fixtures'
import type { PartyId } from '../../domain/types'
import { parties } from '../../infrastructure/data/schema'
import { STRICT_CSP } from '../../presentation/security-headers'

const BASE = 'http://localhost:8787'

function request(path: string, opts: { cookie: string; form?: Record<string, string> }) {
	const headers = new Headers({ origin: BASE, cookie: opts.cookie })
	const body = opts.form ? new URLSearchParams(opts.form) : undefined
	return exports.default.fetch(
		new Request(`${BASE}${path}`, { method: body ? 'POST' : 'GET', headers, body, redirect: 'manual' })
	)
}

describe('editing a drawn party', () => {
	const db = testDb()

	async function drawn() {
		const party = await createDrawnPartyOf(db, 3)
		return { ...party, cookie: await sessionCookie(emailOf(party.owner)) }
	}
	const stored = (id: PartyId) => db.select().from(parties).where(eq(parties.id, id)).get()

	it('offers only the budget and swap date, with no script', async () => {
		const { partyId, cookie } = await drawn()
		expect(await (await request(`/parties/${partyId}`, { cookie })).text()).toContain('Change budget or swap date')
		const res = await request(`/parties/${partyId}/edit`, { cookie })
		expect(res.status).toBe(200)
		expect(res.headers.get('content-security-policy')).toBe(STRICT_CSP)
		const html = await res.text()
		expect(html).toContain('name="budget"')
		expect(html).toContain('name="swapDate"')
		expect(html).not.toMatch(/name="name"|name="emailName"|<script/)
		expect(html).toContain('only the budget and the swap date can change')
	})

	it('saves them, and everyone sees the new ones', async () => {
		const { partyId, cookie, guests } = await drawn()
		const res = await request(`/parties/${partyId}`, { cookie, form: { budget: '75.50', swapDate: '2026-12-24' } })
		expect(res.status).toBe(303)
		expect(await stored(partyId)).toMatchObject({
			name: 'Office party',
			budgetCents: 7550,
			swapDate: '2026-12-24',
			status: 'drawn',
		})
		const guest = await sessionCookie(emailOf(guests[0]))
		const reveal = await (await request(`/parties/${partyId}/recipient`, { cookie: guest })).text()
		expect(reveal).toContain('$75.50')
		expect(reveal).toContain('24 December 2026')
	})

	it('shows what was wrong, keeping what was typed', async () => {
		const { partyId, cookie } = await drawn()
		const res = await request(`/parties/${partyId}`, { cookie, form: { budget: 'lots', swapDate: '2026-12-24' } })
		expect(res.status).toBe(400)
		const html = await res.text()
		expect(html).toContain('Enter the budget as an amount')
		expect(html).toContain('value="2026-12-24"')
		expect(html).not.toContain('name="name"')
		expect((await stored(partyId))?.budgetCents).toBe(5000)
	})

	it('refuses the full form (a draw while the host was editing), and guests', async () => {
		const { partyId, cookie, guests } = await drawn()
		const full = await request(`/parties/${partyId}`, {
			cookie,
			form: { name: 'Renamed', budget: '10', swapDate: '', emailName: '' },
		})
		expect(full.status).toBe(409)
		expect(await full.text()).toContain('only the budget and the swap date can change now')
		expect(await stored(partyId)).toMatchObject({ name: 'Office party', budgetCents: 5000 })

		const guest = await sessionCookie(emailOf(guests[0]))
		expect((await request(`/parties/${partyId}/edit`, { cookie: guest })).status).toBe(403)
		expect(
			(await request(`/parties/${partyId}`, { cookie: guest, form: { budget: '1', swapDate: '' } })).status
		).toBe(403)
		expect((await stored(partyId))?.budgetCents).toBe(5000)
	})
})

describe('editing an open party, for hosts only', () => {
	const db = testDb()

	it("is a 404 for someone outside the party, and refuses a guest's full form", async () => {
		const { partyId, guests } = await createPartyOf(db, 3)
		const stranger = await sessionCookie(emailOf(await createUser(db)))
		expect((await request(`/parties/${partyId}/edit`, { cookie: stranger })).status).toBe(404)

		const guest = await sessionCookie(emailOf(guests[0]))
		const form = { name: 'Renamed', budget: '10', swapDate: '', emailName: 'renamed' }
		expect((await request(`/parties/${partyId}`, { cookie: guest, form })).status).toBe(403)
	})
})
