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
import { addMember, createTestParty, testDb } from '../../../tests/fixtures'
import { partyMembers } from '../../infrastructure/data/schema'
import { createParty } from './create-party'
import { listMyParties } from './list-my-parties'

describe('listMyParties', () => {
	const db = testDb()

	it("lists the user's parties, newest first, with their role and status", async () => {
		const { owner, partyId: first } = await createTestParty(db, 'First')
		const second = await createParty({ db, now: () => new Date(Date.now() + 1000) }, owner, {
			name: 'Second',
			budgetCents: null,
			swapDate: null,
			emailName: 'second',
		})
		if (!second.ok) throw new Error()

		const list = await listMyParties({ db }, owner)
		expect(list.map((p) => [p.id, p.name, p.role, p.memberStatus, p.status])).toEqual([
			[second.value.partyId, 'Second', 'owner', 'approved', 'open'],
			[first, 'First', 'owner', 'approved', 'open'],
		])
	})

	it('includes pending memberships, hides removed ones and other people’s parties', async () => {
		const a = await createTestParty(db, 'Pending here')
		const b = await createTestParty(db, 'Removed from here')
		await createTestParty(db, 'Never joined')
		const guest = await addMember(db, a.partyId, { status: 'pending' })
		await db.insert(partyMembers).values({
			partyId: b.partyId,
			userId: guest.id,
			role: 'guest',
			status: 'removed',
			source: 'link',
			joinedAt: new Date(),
		})

		const list = await listMyParties({ db }, guest)
		expect(list.map((p) => [p.name, p.role, p.memberStatus])).toEqual([['Pending here', 'guest', 'pending']])
	})
})
