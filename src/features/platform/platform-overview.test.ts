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
// The platform owner's overview: every party with its hosts and counts, and never a pairing.
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
	addMember,
	createDrawnPartyOf,
	createTestParty,
	createUser,
	emailOf,
	pairingsOf,
	platformOwner,
	testDb,
} from '../../../tests/fixtures'
import type { PartyId, UserId } from '../../domain/types'
import { partyMembers } from '../../infrastructure/data/schema'
import { platformOverview } from './platform-overview'

const member = (partyId: PartyId, userId: UserId) =>
	and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, userId))

describe('platformOverview', () => {
	const db = testDb()

	it('is for the platform owner only', async () => {
		for (const role of ['organiser', 'user'] as const) {
			expect(await platformOverview({ db }, await createUser(db, role))).toEqual({
				ok: false,
				error: 'forbidden',
			})
		}
	})

	it('lists every party with its hosts and how many are in it', async () => {
		const { owner, partyId } = await createTestParty(db, 'Overview party')
		const coHost = await addMember(db, partyId, { role: 'owner' })
		await addMember(db, partyId) // an approved guest
		await addMember(db, partyId, { status: 'pending' })
		await addMember(db, partyId, { status: 'removed' })
		const sittingOut = await addMember(db, partyId)
		await db.update(partyMembers).set({ participates: false }).where(member(partyId, sittingOut.id))

		const { actor } = await platformOwner(db)
		const result = await platformOverview({ db }, actor)
		if (!result.ok) throw new Error(result.error)
		const party = result.value.parties.find((p) => p.id === partyId)
		// Approved: owner, co-host, guest, sitting out. In the draw: all of them but the one sitting out.
		expect(party).toMatchObject({
			name: 'Overview party',
			status: 'open',
			members: 4,
			pending: 1,
			inDraw: 3,
			viewerIsMember: false,
		})
		expect(party!.hosts.map((h) => h.email).sort()).toEqual([emailOf(owner), emailOf(coHost)].sort())
	})

	it('knows which parties the platform owner is in, so only those link to their page', async () => {
		const { partyId } = await createTestParty(db)
		const { actor } = await platformOwner(db)
		await db.insert(partyMembers).values({
			partyId,
			userId: actor.id,
			role: 'guest',
			status: 'approved',
			source: 'link',
			joinedAt: new Date(),
		})
		const result = await platformOverview({ db }, actor)
		if (!result.ok) throw new Error(result.error)
		expect(result.value.parties.find((p) => p.id === partyId)?.viewerIsMember).toBe(true)
	})

	it('holds no pairing: guests are only counted, so no giver or recipient can show', async () => {
		const { partyId, owner, guests } = await createDrawnPartyOf(db, 4)
		expect((await pairingsOf(db, partyId)).size).toBe(4)

		const { actor } = await platformOwner(db)
		const result = await platformOverview({ db }, actor)
		if (!result.ok) throw new Error(result.error)
		const party = result.value.parties.find((p) => p.id === partyId)!
		expect(Object.keys(party).sort()).toEqual([
			'createdAt',
			'hosts',
			'id',
			'inDraw',
			'members',
			'name',
			'pending',
			'status',
			'swapDate',
			'viewerIsMember',
		])
		expect(party).toMatchObject({ status: 'drawn', members: 4, inDraw: 4 })
		expect(party.hosts).toEqual([{ name: 'Olive Owner', email: emailOf(owner) }])
		const text = JSON.stringify(party)
		for (const g of guests) {
			expect(text).not.toContain(g.id)
			expect(text).not.toContain(emailOf(g))
		}
	})
})
