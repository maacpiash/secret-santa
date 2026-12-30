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
// Deleting a party over HTTP: hosts only, confirmed by typing DELETE (in a popover, or on a page).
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

describe('deleting a party', () => {
	const db = testDb()
	const exists = async (id: PartyId) => Boolean(await db.select().from(parties).where(eq(parties.id, id)).get())

	async function party() {
		const p = await createPartyOf(db, 3)
		return { ...p, host: await sessionCookie(emailOf(p.owner)), guest: await sessionCookie(emailOf(p.guests[0])) }
	}

	it('is offered to hosts on the party page, in a popover with no script, and not to guests', async () => {
		const { partyId, host, guest } = await party()
		const res = await request(`/parties/${partyId}`, { cookie: host })
		expect(res.headers.get('content-security-policy')).toBe(STRICT_CSP)
		const html = await res.text()
		expect(html).toContain('popovertarget="delete-party-dialog"')
		expect(html).toContain(`<a class="without-popover" href="/parties/${partyId}/delete">Delete this party</a>`)
		expect(html).toContain('It&#39;s deleted for everyone in it (3 people)')
		expect(html).not.toContain('<script')
		expect(await (await request(`/parties/${partyId}`, { cookie: guest })).text()).not.toContain('delete')
	})

	it('has a confirmation page for hosts only', async () => {
		const { partyId, host, guest } = await party()
		const page = await request(`/parties/${partyId}/delete`, { cookie: host })
		expect(page.status).toBe(200)
		expect(await page.text()).toContain('Type DELETE to confirm')
		expect((await request(`/parties/${partyId}/delete`, { cookie: guest })).status).toBe(403)
	})

	it('needs DELETE typed, and keeps the party until it is', async () => {
		const { partyId, host } = await party()
		const res = await request(`/parties/${partyId}/delete`, { cookie: host, form: { confirm: 'delete' } })
		expect(res.status).toBe(400)
		expect(await res.text()).toContain('Type DELETE, in capitals, to confirm.')
		expect(await exists(partyId)).toBe(true)
	})

	it('deletes a drawn party, then it’s gone for everyone', async () => {
		const p = await createDrawnPartyOf(db, 3)
		const host = await sessionCookie(emailOf(p.owner))
		const guest = await sessionCookie(emailOf(p.guests[0]))
		expect(await (await request(`/parties/${p.partyId}`, { cookie: host })).text()).toContain(
			'nobody will be able to see who they'
		)

		const res = await request(`/parties/${p.partyId}/delete`, { cookie: host, form: { confirm: 'DELETE' } })
		expect(res.status).toBe(303)
		expect(res.headers.get('location')).toBe('/?deleted=1')
		expect(await exists(p.partyId)).toBe(false)
		expect(await (await request('/?deleted=1', { cookie: host })).text()).toContain('The party has been deleted.')
		expect((await request(`/parties/${p.partyId}`, { cookie: guest })).status).toBe(404)
		expect((await request(`/parties/${p.partyId}/recipient`, { cookie: guest })).status).toBe(404)
	})

	it('refuses guests', async () => {
		const { partyId, guest } = await party()
		expect(
			(await request(`/parties/${partyId}/delete`, { cookie: guest, form: { confirm: 'DELETE' } })).status
		).toBe(403)
		expect(await exists(partyId)).toBe(true)
	})
})

describe('deleting a party, for anyone else', () => {
	const db = testDb()

	it("is a 404 outside the party, and a guest's unconfirmed form is refused too", async () => {
		const { partyId, guests } = await createPartyOf(db, 3)
		const stranger = await sessionCookie(emailOf(await createUser(db)))
		expect((await request(`/parties/${partyId}/delete`, { cookie: stranger })).status).toBe(404)
		const guest = await sessionCookie(emailOf(guests[0]))
		expect((await request(`/parties/${partyId}/delete`, { cookie: guest, form: { confirm: 'no' } })).status).toBe(
			403
		)
	})
})
