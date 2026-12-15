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
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { addMember, createTestParty, setPartyStatus, testDb } from '../../../tests/fixtures'
import type { IsoDate } from '../../domain/types'
import { parties } from '../../infrastructure/data/schema'
import { updateParty } from './update-party'

describe('updateParty', () => {
	const db = testDb()
	const details = { name: 'Renamed', budgetCents: 2500, swapDate: '2026-12-20' as IsoDate, emailName: 'renamed' }
	const nameOf = async (id: string) =>
		(
			await db
				.select()
				.from(parties)
				.where(eq(parties.id, id as never))
				.get()
		)?.name

	it('lets owners (including co-hosts) edit an open or locked party', async () => {
		const { owner, partyId } = await createTestParty(db)
		const coHost = await addMember(db, partyId, { role: 'owner' })

		expect(await updateParty({ db }, owner, { partyId, details })).toEqual({ ok: true, value: null })
		expect(await db.select().from(parties).where(eq(parties.id, partyId)).get()).toMatchObject(details)

		await setPartyStatus(db, partyId, 'locked')
		const r = await updateParty({ db }, coHost, { partyId, details: { ...details, name: 'Locked rename' } })
		expect(r.ok).toBe(true)
		expect(await nameOf(partyId)).toBe('Locked rename')
	})

	it('refuses guests', async () => {
		const { partyId } = await createTestParty(db)
		const guest = await addMember(db, partyId)
		expect(await updateParty({ db }, guest, { partyId, details })).toEqual({ ok: false, error: 'forbidden' })
		expect(await updateParty({ db }, guest, { partyId, details: { budgetCents: 1, swapDate: null } })).toEqual({
			ok: false,
			error: 'forbidden',
		})
		expect(await db.select().from(parties).where(eq(parties.id, partyId)).get()).toMatchObject({
			name: 'Office party',
			budgetCents: 5000,
		})
	})

	it('once the party is drawn, changes only the budget and swap date', async () => {
		const { owner, partyId } = await createTestParty(db)
		await setPartyStatus(db, partyId, 'drawn')
		expect(await updateParty({ db }, owner, { partyId, details })).toEqual({ ok: false, error: 'party_drawn' })
		expect(await nameOf(partyId)).toBe('Office party')

		const gift = { budgetCents: 7550, swapDate: '2026-12-24' as IsoDate }
		expect(await updateParty({ db }, owner, { partyId, details: gift })).toEqual({ ok: true, value: null })
		expect(await db.select().from(parties).where(eq(parties.id, partyId)).get()).toMatchObject({
			...gift,
			name: 'Office party',
			emailName: 'office-party',
			status: 'drawn',
		})
		// And back to none.
		await updateParty({ db }, owner, { partyId, details: { budgetCents: null, swapDate: null } })
		expect(await db.select().from(parties).where(eq(parties.id, partyId)).get()).toMatchObject({
			budgetCents: null,
			swapDate: null,
		})
	})
})
