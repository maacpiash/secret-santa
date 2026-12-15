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
import type { PartyId } from '../../domain/types'
import { parties } from '../../infrastructure/data/schema'
import { sha256Hex } from '../../infrastructure/security/tokens'
import { disableShareLink } from './disable-share-link'
import { rotateShareLink } from './rotate-share-link'

describe('share link', () => {
	const db = testDb()
	const storedHash = async (partyId: PartyId) =>
		(await db.select({ h: parties.joinTokenHash }).from(parties).where(eq(parties.id, partyId)).get())?.h

	it('stores only the hash of the token it returns', async () => {
		const { owner, partyId } = await createTestParty(db)
		const result = await rotateShareLink({ db }, owner, partyId)
		expect(result.ok).toBe(true)
		if (!result.ok) return

		expect(result.value.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
		expect(await storedHash(partyId)).toBe(await sha256Hex(result.value.token))
	})

	it('rotating replaces the old link', async () => {
		const { owner, partyId } = await createTestParty(db)
		const tokens = ['first-token', 'second-token']
		await rotateShareLink({ db, newToken: () => tokens[0] }, owner, partyId)
		await rotateShareLink({ db, newToken: () => tokens[1] }, owner, partyId)
		expect(await storedHash(partyId)).toBe(await sha256Hex('second-token'))
	})

	it('disabling clears it, even when locked', async () => {
		const { owner, partyId } = await createTestParty(db)
		await rotateShareLink({ db }, owner, partyId)
		await setPartyStatus(db, partyId, 'locked')
		expect(await disableShareLink({ db }, owner, partyId)).toEqual({ ok: true, value: null })
		expect(await storedHash(partyId)).toBeNull()
	})

	it('only open parties get a new link', async () => {
		const { owner, partyId } = await createTestParty(db)
		await setPartyStatus(db, partyId, 'locked')
		expect(await rotateShareLink({ db }, owner, partyId)).toEqual({ ok: false, error: 'party_not_open' })
		expect(await storedHash(partyId)).toBeNull()
	})

	it('refuses guests both ways', async () => {
		const { owner, partyId } = await createTestParty(db)
		await rotateShareLink({ db, newToken: () => 'owners-token' }, owner, partyId)
		const guest = await addMember(db, partyId)
		expect(await rotateShareLink({ db }, guest, partyId)).toEqual({ ok: false, error: 'forbidden' })
		expect(await disableShareLink({ db }, guest, partyId)).toEqual({ ok: false, error: 'forbidden' })
		expect(await storedHash(partyId)).toBe(await sha256Hex('owners-token'))
	})
})
