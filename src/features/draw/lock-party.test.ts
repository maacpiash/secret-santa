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
import { addMember, createPartyOf, createTestParty, setPartyStatus, testDb } from '../../../tests/fixtures'
import { partyStatus } from './party-status'
import { lockParty } from './lock-party'
import { unlockParty } from './unlock-party'

describe('lockParty', () => {
	const db = testDb()

	it('locks an open party with nobody waiting', async () => {
		const { owner, partyId } = await createPartyOf(db, 3)
		expect(await lockParty({ db }, owner, partyId)).toEqual({ ok: true, value: { changed: true } })
		expect(await partyStatus(db, partyId)).toBe('locked')
	})

	it('is for hosts only', async () => {
		const { partyId, guests } = await createPartyOf(db, 3)
		expect(await lockParty({ db }, guests[0], partyId)).toEqual({ ok: false, error: 'forbidden' })
		expect(await partyStatus(db, partyId)).toBe('open')
	})

	it('refuses while anyone is waiting for approval', async () => {
		const { owner, partyId } = await createPartyOf(db, 3)
		await addMember(db, partyId, { status: 'pending' })
		expect(await lockParty({ db }, owner, partyId)).toEqual({ ok: false, error: 'has_pending' })
		expect(await partyStatus(db, partyId)).toBe('open')
	})

	it('treats locking twice as done, without a second change', async () => {
		const { owner, partyId } = await createPartyOf(db, 3)
		await lockParty({ db }, owner, partyId)
		expect(await lockParty({ db }, owner, partyId)).toEqual({ ok: true, value: { changed: false } })
	})

	it('two hosts locking at once: exactly one changes it', async () => {
		const { owner, partyId } = await createTestParty(db)
		const coHost = await addMember(db, partyId, { role: 'owner' })
		const results = await Promise.all([lockParty({ db }, owner, partyId), lockParty({ db }, coHost, partyId)])
		expect(results.map((r) => r.ok && r.value.changed).filter(Boolean)).toHaveLength(1)
	})

	it("can't lock a drawn party", async () => {
		const { owner, partyId } = await createPartyOf(db, 3)
		await setPartyStatus(db, partyId, 'drawn')
		expect(await lockParty({ db }, owner, partyId)).toEqual({ ok: false, error: 'party_drawn' })
	})
})

describe('unlockParty', () => {
	const db = testDb()

	it('reopens a locked party, for hosts only', async () => {
		const { owner, partyId, guests } = await createPartyOf(db, 3)
		await lockParty({ db }, owner, partyId)
		expect(await unlockParty({ db }, guests[0], partyId)).toEqual({ ok: false, error: 'forbidden' })
		expect(await unlockParty({ db }, owner, partyId)).toEqual({ ok: true, value: { changed: true } })
		expect(await partyStatus(db, partyId)).toBe('open')
		expect(await unlockParty({ db }, owner, partyId)).toEqual({ ok: true, value: { changed: false } })
	})

	it('never reopens a drawn party', async () => {
		const { owner, partyId } = await createPartyOf(db, 3)
		await setPartyStatus(db, partyId, 'drawn')
		expect(await unlockParty({ db }, owner, partyId)).toEqual({ ok: false, error: 'party_drawn' })
		expect(await partyStatus(db, partyId)).toBe('drawn')
	})
})
