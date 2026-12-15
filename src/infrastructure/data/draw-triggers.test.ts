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
// The database's own rules for the draw (migrations 0001 and 0004): what the app's guarded
// statements rely on when it gets something wrong, or when two requests race.
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { addMember, createDrawnPartyOf, createPartyOf, pairingsOf, testDb } from '../../../tests/fixtures'
import type { PartyId, UserId } from '../../domain/types'
import { hasDbErrorCode } from './errors'
import { assignments, partyMembers } from './schema'

const db = testDb()
/** Fails with the trigger's code (Drizzle wraps the error, so look through its causes). */
const failsWith = (query: Promise<unknown>, code: string) =>
	expect(query).rejects.toSatisfy((err) => hasDbErrorCode(err, code))
const remove = (partyId: PartyId, userId: UserId) =>
	db
		.update(partyMembers)
		.set({ status: 'removed' })
		.where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, userId)))
const dropRows = (partyId: PartyId, userId: UserId) =>
	Promise.all([
		db.delete(assignments).where(and(eq(assignments.partyId, partyId), eq(assignments.giverId, userId))),
		db.delete(assignments).where(and(eq(assignments.partyId, partyId), eq(assignments.recipientId, userId))),
	])
const assign = (partyId: PartyId, giverId: UserId, recipientId: UserId) =>
	db.insert(assignments).values({ partyId, giverId, recipientId, createdAt: new Date() })

describe('after the draw', () => {
	it("won't remove someone who still has assignments", async () => {
		const { partyId, guests } = await createDrawnPartyOf(db, 4)
		await failsWith(remove(partyId, guests[0].id), 'party_not_open')
	})

	it('removes someone once their assignments are gone, but never changes who participates', async () => {
		const { partyId, guests } = await createDrawnPartyOf(db, 4)
		await dropRows(partyId, guests[0].id)
		await expect(remove(partyId, guests[0].id)).resolves.toBeDefined()
		await failsWith(
			db.update(partyMembers).set({ participates: false }).where(eq(partyMembers.userId, guests[1].id)),
			'party_not_open'
		)
	})

	it('adds nothing to a complete loop', async () => {
		const { partyId, owner, guests } = await createDrawnPartyOf(db, 4)
		await expect(assign(partyId, owner.id, guests[0].id)).rejects.toThrow()
	})

	it('fills the gap someone left, with at least 3 still in the draw', async () => {
		const { partyId, everyone } = await createDrawnPartyOf(db, 4)
		const pairs = await pairingsOf(db, partyId)
		const leaver = everyone[1].id
		const santa = [...pairs].find(([, r]) => r === leaver)![0]
		const next = pairs.get(leaver)!
		await dropRows(partyId, leaver)
		await remove(partyId, leaver)
		await expect(assign(partyId, santa, next)).resolves.toBeDefined()
	})

	it("won't fill a gap with only 2 left, or between people outside the draw", async () => {
		const { partyId, everyone } = await createDrawnPartyOf(db, 3)
		const [a, b, c] = everyone.map((p) => p.id)
		await dropRows(partyId, c)
		await remove(partyId, c)
		const pairs = await pairingsOf(db, partyId)
		const [giver] = [...[a, b]].filter((p) => !pairs.has(p))
		const recipient = [a, b].find((p) => ![...pairs.values()].includes(p))!
		await failsWith(assign(partyId, giver, recipient), 'invalid_assignment')
		await expect(assign(partyId, c, a)).rejects.toThrow()
	})
})

describe('before the draw', () => {
	it('only accepts assignments while locked', async () => {
		const { partyId, owner, guests } = await createPartyOf(db, 3)
		await failsWith(assign(partyId, owner.id, guests[0].id), 'invalid_assignment')
	})

	it('still lets an open party remove people', async () => {
		const { partyId } = await createPartyOf(db, 3)
		const guest = await addMember(db, partyId)
		await expect(remove(partyId, guest.id)).resolves.toBeDefined()
	})
})
