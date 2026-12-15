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
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { addMember, createDrawnPartyOf, createTestParty, createUser, emailOf, testDb } from '../../../tests/fixtures'
import type { InviteId, PartyId } from '../../domain/types'
import {
	assignments,
	exclusions,
	invites,
	parties,
	partyMembers,
	partyMessages,
} from '../../infrastructure/data/schema'
import { deleteParty } from './delete-party'

describe('deleteParty', () => {
	const db = testDb()
	const exists = async (id: PartyId) => Boolean(await db.select().from(parties).where(eq(parties.id, id)).get())

	it('deletes a drawn party for everyone, with everything in it', async () => {
		const { owner, partyId, guests } = await createDrawnPartyOf(db, 3)
		// An invite a guest accepted, which their membership points to.
		const inviteId = crypto.randomUUID() as InviteId
		const at = new Date()
		await db.insert(invites).values({
			id: inviteId,
			kind: 'party',
			partyId,
			role: 'guest',
			email: emailOf(guests[0]),
			tokenHash: inviteId,
			invitedBy: owner.id,
			createdAt: at,
			expiresAt: at,
			acceptedAt: at,
			acceptedBy: guests[0].id,
		})
		await db
			.update(partyMembers)
			.set({ inviteId })
			.where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, guests[0].id)))
		await db
			.insert(partyMessages)
			.values({ partyId, kind: 'reveal_page', bodyHtml: '<p>Hi</p>', updatedAt: new Date(), updatedBy: owner.id })

		expect(await deleteParty({ db }, owner, partyId)).toEqual({ ok: true, value: null })
		expect(await exists(partyId)).toBe(false)
		for (const table of [partyMembers, invites, assignments, partyMessages]) {
			expect(await db.select().from(table).where(eq(table.partyId, partyId)).all()).toEqual([])
		}
	})

	it('lets a co-host delete an open one, with its exclusions, and leaves other parties alone', async () => {
		const { partyId } = await createTestParty(db)
		const other = await createTestParty(db)
		const coHost = await addMember(db, partyId, { role: 'owner' })
		const guest = await addMember(db, partyId)
		const [userA, userB] = [coHost.id, guest.id].sort()
		await db.insert(exclusions).values({ partyId, userA, userB, createdAt: new Date() })
		expect(await deleteParty({ db }, coHost, partyId)).toEqual({ ok: true, value: null })
		expect(await exists(partyId)).toBe(false)
		expect(await db.select().from(exclusions).where(eq(exclusions.partyId, partyId)).all()).toEqual([])
		expect(await exists(other.partyId)).toBe(true)
	})

	it('refuses guests and anyone not in it, and says nothing about a party they can’t see', async () => {
		const { partyId } = await createTestParty(db)
		const guest = await addMember(db, partyId)
		const pending = await addMember(db, partyId, { status: 'pending' })
		const removed = await addMember(db, partyId, { status: 'removed' })
		expect(await deleteParty({ db }, guest, partyId)).toEqual({ ok: false, error: 'forbidden' })
		expect(await deleteParty({ db }, pending, partyId)).toEqual({ ok: false, error: 'forbidden' })
		expect(await deleteParty({ db }, removed, partyId)).toEqual({ ok: false, error: 'party_not_found' })
		expect(await deleteParty({ db }, await createUser(db, 'organiser'), partyId)).toEqual({
			ok: false,
			error: 'party_not_found',
		})
		expect(await exists(partyId)).toBe(true)
	})

	it('is not found the second time', async () => {
		const { owner, partyId } = await createTestParty(db)
		await deleteParty({ db }, owner, partyId)
		expect(await deleteParty({ db }, owner, partyId)).toEqual({ ok: false, error: 'party_not_found' })
	})
})
