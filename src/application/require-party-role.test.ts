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
import { addMember, createTestParty, createUser, testDb } from '../../tests/fixtures'
import type { PartyId } from '../domain/types'
import { requirePartyRole } from './require-party-role'

describe('requirePartyRole', () => {
	const db = testDb()

	it('lets owners through for both roles', async () => {
		const { owner, partyId } = await createTestParty(db)
		expect(await requirePartyRole(db, partyId, owner.id, 'owner')).toEqual({
			ok: true,
			value: { partyId, partyStatus: 'open', role: 'owner' },
		})
		expect((await requirePartyRole(db, partyId, owner.id, 'guest')).ok).toBe(true)
	})

	it('lets approved guests through only as guests', async () => {
		const { partyId } = await createTestParty(db)
		const guest = await addMember(db, partyId)
		expect((await requirePartyRole(db, partyId, guest.id, 'guest')).ok).toBe(true)
		expect(await requirePartyRole(db, partyId, guest.id, 'owner')).toEqual({ ok: false, error: 'forbidden' })
	})

	it('refuses pending members', async () => {
		const { partyId } = await createTestParty(db)
		const pending = await addMember(db, partyId, { status: 'pending' })
		expect(await requirePartyRole(db, partyId, pending.id, 'guest')).toEqual({ ok: false, error: 'forbidden' })
	})

	it("doesn't reveal the party to removed members, strangers or unknown ids", async () => {
		const { owner, partyId } = await createTestParty(db)
		const removed = await addMember(db, partyId, { status: 'removed' })
		const stranger = await createUser(db)
		const notFound = { ok: false, error: 'party_not_found' }
		expect(await requirePartyRole(db, partyId, removed.id, 'guest')).toEqual(notFound)
		expect(await requirePartyRole(db, partyId, stranger.id, 'guest')).toEqual(notFound)
		expect(await requirePartyRole(db, 'nope' as PartyId, owner.id, 'guest')).toEqual(notFound)
	})
})
