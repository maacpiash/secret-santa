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
import { describe, expect, it } from 'vitest'
import { addMember, createTestParty, createUser, testDb } from '../../../tests/fixtures'
import { getParty } from './get-party'

describe('getParty', () => {
	const db = testDb()

	it('gives owners the management view: members (names, no emails) and share link state', async () => {
		const { owner, partyId } = await createTestParty(db)
		await addMember(db, partyId, { name: 'Gus Guest' })
		await addMember(db, partyId, { name: 'Pat Pending', status: 'pending' })
		await addMember(db, partyId, { name: 'Rex Removed', status: 'removed' })

		const result = await getParty({ db }, owner, partyId)
		expect(result.ok).toBe(true)
		if (!result.ok) return
		expect(result.value.viewer).toEqual({ userId: owner.id, role: 'owner', status: 'approved', participates: true })
		expect(result.value.party).toMatchObject({
			id: partyId,
			name: 'Office party',
			status: 'open',
			budgetCents: 5000,
		})
		expect(result.value.management?.shareLinkEnabled).toBe(false)
		expect(result.value.management?.members.map((m) => [m.name, m.role, m.status])).toEqual([
			['Olive Owner', 'owner', 'approved'],
			['Gus Guest', 'guest', 'approved'],
			['Pat Pending', 'guest', 'pending'],
		])
		expect(JSON.stringify(result.value)).not.toContain('@')
	})

	it('shows guests and pending members the party without the management view', async () => {
		const { partyId } = await createTestParty(db)
		const guest = await addMember(db, partyId)
		const pending = await addMember(db, partyId, { status: 'pending' })

		const asGuest = await getParty({ db }, guest, partyId)
		const asPending = await getParty({ db }, pending, partyId)
		expect(asGuest.ok && asGuest.value.management).toBe(null)
		expect(asPending.ok && asPending.value.viewer).toEqual({
			userId: pending.id,
			role: 'guest',
			status: 'pending',
			participates: true,
		})
		expect(asPending.ok && asPending.value.management).toBe(null)
	})

	it('is not found for strangers and removed members', async () => {
		const { partyId } = await createTestParty(db)
		const removed = await addMember(db, partyId, { status: 'removed' })
		const stranger = await createUser(db)
		expect(await getParty({ db }, removed, partyId)).toEqual({ ok: false, error: 'party_not_found' })
		expect(await getParty({ db }, stranger, partyId)).toEqual({ ok: false, error: 'party_not_found' })
	})
})
