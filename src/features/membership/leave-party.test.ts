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
import {
	addMember,
	captureMailer,
	createPartyWithShareLink,
	createTestParty,
	createUser,
	getMember,
	setPartyStatus,
	testDb,
} from '../../../tests/fixtures'
import { joinViaLink } from './join-via-link'
import { leaveParty } from './leave-party'
import { previewLeave } from './preview-leave'
import type { Db } from '../../infrastructure/data/client'

const deps = (db: Db) => ({ db, mailer: captureMailer().mailer, baseUrl: 'http://localhost:8787' })

describe('leaveParty', () => {
	const db = testDb()

	it('lets guests leave and pending members withdraw, keeping the rows', async () => {
		const { partyId } = await createTestParty(db)
		const guest = await addMember(db, partyId)
		const pending = await addMember(db, partyId, { status: 'pending' })

		for (const m of [guest, pending]) {
			expect(await leaveParty(deps(db), m, partyId)).toEqual({
				ok: true,
				value: { dropOut: { kind: 'none', partyId } },
			})
			expect(await getMember(db, partyId, m.id)).toMatchObject({
				status: 'removed',
				removedAt: expect.any(Date) as Date,
			})
		}
	})

	it('lets a co-host step down and leave, but not the last owner', async () => {
		const { owner, partyId } = await createTestParty(db)
		const coHost = await addMember(db, partyId, { role: 'owner' })

		expect(await leaveParty(deps(db), coHost, partyId)).toEqual({
			ok: true,
			value: { dropOut: { kind: 'none', partyId } },
		})
		expect(await getMember(db, partyId, coHost.id)).toMatchObject({ role: 'guest', status: 'removed' })

		expect(await leaveParty(deps(db), owner, partyId)).toEqual({ ok: false, error: 'last_owner' })
		expect(await getMember(db, partyId, owner.id)).toMatchObject({ role: 'owner', status: 'approved' })
	})

	it('refuses once the party is locked', async () => {
		const { partyId } = await createTestParty(db)
		const guest = await addMember(db, partyId)
		await setPartyStatus(db, partyId, 'locked')
		expect(await leaveParty(deps(db), guest, partyId)).toEqual({ ok: false, error: 'party_not_open' })
		expect((await getMember(db, partyId, guest.id))?.status).toBe('approved')
	})

	it('is not found for strangers and people who already left', async () => {
		const { partyId } = await createTestParty(db)
		const stranger = await createUser(db)
		const guest = await addMember(db, partyId)
		await leaveParty(deps(db), guest, partyId)
		expect(await leaveParty(deps(db), stranger, partyId)).toEqual({ ok: false, error: 'party_not_found' })
		expect(await leaveParty(deps(db), guest, partyId)).toEqual({ ok: false, error: 'party_not_found' })
	})

	it("leaving is like being removed: the share link doesn't bring you back", async () => {
		const { partyId, token } = await createPartyWithShareLink(db)
		const friend = await createUser(db)
		await joinViaLink({ db }, friend, token)
		await leaveParty(deps(db), friend, partyId)
		expect(await joinViaLink({ db }, friend, token)).toEqual({ ok: false, error: 'removed' })
	})
})

describe('previewLeave', () => {
	const db = testDb()

	it('describes the party to current members only', async () => {
		const { owner, partyId } = await createTestParty(db, 'Family Christmas')
		expect(await previewLeave({ db }, owner, partyId)).toEqual({
			ok: true,
			value: { name: 'Family Christmas', partyStatus: 'open', role: 'owner', status: 'approved' },
		})
		const stranger = await createUser(db)
		expect(await previewLeave({ db }, stranger, partyId)).toEqual({ ok: false, error: 'party_not_found' })
	})
})
