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
// The party page and the new-party form over HTTP: what hosts and guests read in each state.
import { exports } from 'cloudflare:workers'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { createPartyOf, createUser, emailOf, sessionCookie, setPartyStatus, testDb } from '../../../tests/fixtures'
import type { IsoDate, PartyId, UserId } from '../../domain/types'
import { parties, partyMembers } from '../../infrastructure/data/schema'

const BASE = 'http://localhost:8787'

function request(path: string, opts: { cookie: string; form?: Record<string, string> }) {
	const headers = new Headers({ origin: BASE, cookie: opts.cookie })
	const body = opts.form ? new URLSearchParams(opts.form) : undefined
	return exports.default.fetch(
		new Request(`${BASE}${path}`, { method: body ? 'POST' : 'GET', headers, body, redirect: 'manual' })
	)
}
const textOf = async (res: Response) => (await res.text()).replaceAll('&#39;', "'")

describe('the party page', () => {
	const db = testDb()
	const setParty = (partyId: PartyId, values: Partial<typeof parties.$inferInsert>) =>
		db.update(parties).set(values).where(eq(parties.id, partyId))
	const leaveOut = (partyId: PartyId, userId: UserId) =>
		db
			.update(partyMembers)
			.set({ participates: false })
			.where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, userId)))

	it('shows the budget in cents when it has them, or says it was never set, and the swap date on the home page', async () => {
		const { owner, partyId } = await createPartyOf(db, 3, 'Cents party')
		const cookie = await sessionCookie(emailOf(owner))
		await setParty(partyId, { budgetCents: 7550, swapDate: '2026-12-20' as IsoDate })
		expect(await textOf(await request(`/parties/${partyId}`, { cookie }))).toContain('$75.50')
		expect(await textOf(await request('/', { cookie }))).toMatch(/Cents party[\s\S]*· Sun 20 December/)

		await setParty(partyId, { budgetCents: null })
		expect(await textOf(await request(`/parties/${partyId}`, { cookie }))).toMatch(/Budget<\/dt>\s*<dd>Not set/)
	})

	it('shows hosts who is left out of the draw, with a button to put them back', async () => {
		const { owner, partyId, guests } = await createPartyOf(db, 3)
		await leaveOut(partyId, guests[0].id)
		const html = await textOf(await request(`/parties/${partyId}`, { cookie: await sessionCookie(emailOf(owner)) }))
		expect(html).toContain(' · not in the draw')
		expect(html).toContain('Put in draw')
	})

	it("tells a guest left out of a drawn party that they're not in it", async () => {
		const { partyId, guests } = await createPartyOf(db, 4)
		await leaveOut(partyId, guests[0].id)
		await setPartyStatus(db, partyId, 'drawn')
		const html = await textOf(
			await request(`/parties/${partyId}`, { cookie: await sessionCookie(emailOf(guests[0])) })
		)
		expect(html).toContain("You're not in the draw for this party.")
	})

	it("offers no draw button on a locked party that's too small to draw", async () => {
		const { owner, partyId } = await createPartyOf(db, 2)
		await setPartyStatus(db, partyId, 'locked')
		const html = await textOf(await request(`/parties/${partyId}`, { cookie: await sessionCookie(emailOf(owner)) }))
		expect(html).not.toContain('popovertarget="draw-dialog"')
		expect(html).toContain('need to be in the draw')
	})

	it('works for a party made before parties had an email name: the form, the draw and a drop-out', async () => {
		const { owner, partyId, guests } = await createPartyOf(db, 4)
		await setParty(partyId, { emailName: null })
		const host = await sessionCookie(emailOf(owner))
		expect(await textOf(await request(`/parties/${partyId}/edit`, { cookie: host }))).toContain(
			'name="emailName" value=""'
		)
		expect(await textOf(await request(`/parties/${partyId}/messages/draw`, { cookie: host }))).toContain('Preview')

		expect((await request(`/parties/${partyId}/lock`, { cookie: host, form: {} })).status).toBe(303)
		expect((await request(`/parties/${partyId}/draw`, { cookie: host, form: {} })).status).toBe(303)
		const leave = await request(`/parties/${partyId}/leave`, {
			cookie: await sessionCookie(emailOf(guests[0])),
			form: {},
		})
		expect(leave.status).toBe(303)
	})
})

describe('the new-party form', () => {
	const db = testDb()

	it("is a 404 for someone who can't create parties, even filled in", async () => {
		const cookie = await sessionCookie(emailOf(await createUser(db)))
		const form = { name: 'Xmas', budget: '20', swapDate: '', emailName: '' }
		expect((await request('/parties', { cookie, form })).status).toBe(404)
	})

	it('lets a host rename an open party', async () => {
		const { owner, partyId } = await createPartyOf(db, 3, 'Old name')
		const cookie = await sessionCookie(emailOf(owner))
		const form = { name: 'New name', budget: '30', swapDate: '2026-12-24', emailName: 'new-name' }
		const res = await request(`/parties/${partyId}`, { cookie, form })
		expect(res.headers.get('location')).toBe(`/parties/${partyId}`)
		const party = await db.select().from(parties).where(eq(parties.id, partyId)).get()
		expect(party).toMatchObject({
			name: 'New name',
			budgetCents: 3000,
			swapDate: '2026-12-24',
			emailName: 'new-name',
		})
	})

	it('says what is wrong with the swap date and the email name', async () => {
		const cookie = await sessionCookie(emailOf(await createUser(db, 'organiser')))
		const res = await request('/parties', {
			cookie,
			form: { name: 'Xmas', budget: '20', swapDate: '2026-13-01', emailName: 'Not Valid!' },
		})
		expect(res.status).toBe(400)
		const html = await textOf(res)
		expect(html).toContain('Enter a real date.')
		expect(html).toContain('Use lowercase letters, numbers and hyphens')
	})
})
