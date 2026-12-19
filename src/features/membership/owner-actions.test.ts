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
	createTestParty,
	createUser,
	getMember,
	setPartyStatus,
	testDb,
} from '../../../tests/fixtures'
import type { UserId } from '../../domain/types'
import { approveMember } from './approve-member'
import { removeMember } from './remove-member'
import { setCoHost } from './set-co-host'
import { setParticipates } from './set-participates'
import type { Db } from '../../infrastructure/data/client'

const deps = (db: Db) => ({ db, mailer: captureMailer().mailer, baseUrl: 'http://localhost:8787' })

const db = testDb()

describe('approveMember', () => {
	it('approves a pending member and records who approved them', async () => {
		const { owner, partyId } = await createTestParty(db)
		const friend = await addMember(db, partyId, { status: 'pending' })
		const now = new Date('2026-12-01T10:00:00Z')

		expect(await approveMember({ db, now: () => now }, owner, { partyId, userId: friend.id })).toEqual({
			ok: true,
			value: null,
		})
		expect(await getMember(db, partyId, friend.id)).toMatchObject({
			status: 'approved',
			approvedAt: now,
			approvedBy: owner.id,
		})
	})

	it('explains why nothing changed', async () => {
		const { owner, partyId } = await createTestParty(db)
		const approved = await addMember(db, partyId)
		const removed = await addMember(db, partyId, { status: 'removed' })
		const pending = await addMember(db, partyId, { status: 'pending' })
		const stranger = await createUser(db)
		const approve = (userId: UserId) => approveMember({ db }, owner, { partyId, userId })

		expect(await approve(approved.id)).toEqual({ ok: false, error: 'not_pending' })
		expect(await approve(removed.id)).toEqual({ ok: false, error: 'member_not_found' })
		expect(await approve(stranger.id)).toEqual({ ok: false, error: 'member_not_found' })

		await setPartyStatus(db, partyId, 'locked')
		expect(await approve(pending.id)).toEqual({ ok: false, error: 'party_not_open' })
		expect((await getMember(db, partyId, pending.id))?.status).toBe('pending')
	})

	it('is for owners only', async () => {
		const { partyId } = await createTestParty(db)
		const guest = await addMember(db, partyId)
		const pending = await addMember(db, partyId, { status: 'pending' })
		expect(await approveMember({ db }, guest, { partyId, userId: pending.id })).toEqual({
			ok: false,
			error: 'forbidden',
		})
		expect(await approveMember({ db }, pending, { partyId, userId: pending.id })).toEqual({
			ok: false,
			error: 'forbidden',
		})
	})
})

describe('removeMember', () => {
	it('removes approved guests and declines pending ones, keeping the rows', async () => {
		const { owner, partyId } = await createTestParty(db)
		const guest = await addMember(db, partyId)
		const pending = await addMember(db, partyId, { status: 'pending' })

		for (const m of [guest, pending]) {
			expect(await removeMember(deps(db), owner, { partyId, userId: m.id })).toEqual({
				ok: true,
				value: { dropOut: { kind: 'none', partyId } },
			})
			expect(await getMember(db, partyId, m.id)).toMatchObject({
				status: 'removed',
				removedAt: expect.any(Date) as Date,
			})
		}
		expect(await removeMember(deps(db), owner, { partyId, userId: guest.id })).toEqual({
			ok: false,
			error: 'member_not_found',
		})
	})

	it("won't remove owners, or anyone once locked", async () => {
		const { owner, partyId } = await createTestParty(db)
		const coHost = await addMember(db, partyId, { role: 'owner' })
		const guest = await addMember(db, partyId)

		expect(await removeMember(deps(db), owner, { partyId, userId: coHost.id })).toEqual({
			ok: false,
			error: 'member_is_owner',
		})
		expect(await removeMember(deps(db), owner, { partyId, userId: owner.id })).toEqual({
			ok: false,
			error: 'member_is_owner',
		})

		await setPartyStatus(db, partyId, 'locked')
		expect(await removeMember(deps(db), owner, { partyId, userId: guest.id })).toEqual({
			ok: false,
			error: 'party_not_open',
		})
	})

	it('is for owners only', async () => {
		const { owner, partyId } = await createTestParty(db)
		const guest = await addMember(db, partyId)
		const other = await addMember(db, partyId)
		expect(await removeMember(deps(db), guest, { partyId, userId: other.id })).toEqual({
			ok: false,
			error: 'forbidden',
		})
		expect(await removeMember(deps(db), guest, { partyId, userId: owner.id })).toEqual({
			ok: false,
			error: 'forbidden',
		})
	})
})

describe('setCoHost', () => {
	it('promotes and demotes, even after the party is locked or drawn', async () => {
		const { owner, partyId } = await createTestParty(db)
		const guest = await addMember(db, partyId)

		await setPartyStatus(db, partyId, 'locked')
		expect(await setCoHost({ db }, owner, { partyId, userId: guest.id, coHost: true })).toEqual({
			ok: true,
			value: null,
		})
		expect((await getMember(db, partyId, guest.id))?.role).toBe('owner')

		await setPartyStatus(db, partyId, 'drawn')
		expect(await setCoHost({ db }, guest, { partyId, userId: owner.id, coHost: false })).toEqual({
			ok: true,
			value: null,
		})
		expect((await getMember(db, partyId, owner.id))?.role).toBe('guest')
	})

	it("won't demote the last owner, including yourself", async () => {
		const { owner, partyId } = await createTestParty(db)
		expect(await setCoHost({ db }, owner, { partyId, userId: owner.id, coHost: false })).toEqual({
			ok: false,
			error: 'last_owner',
		})
		expect((await getMember(db, partyId, owner.id))?.role).toBe('owner')
	})

	it('needs an approved member, and is a no-op when already so', async () => {
		const { owner, partyId } = await createTestParty(db)
		const pending = await addMember(db, partyId, { status: 'pending' })
		const removed = await addMember(db, partyId, { status: 'removed' })
		expect(await setCoHost({ db }, owner, { partyId, userId: pending.id, coHost: true })).toEqual({
			ok: false,
			error: 'not_approved',
		})
		expect(await setCoHost({ db }, owner, { partyId, userId: removed.id, coHost: true })).toEqual({
			ok: false,
			error: 'member_not_found',
		})
		expect(await setCoHost({ db }, owner, { partyId, userId: owner.id, coHost: true })).toEqual({
			ok: true,
			value: null,
		})
	})

	it('is for owners only', async () => {
		const { partyId } = await createTestParty(db)
		const guest = await addMember(db, partyId)
		expect(await setCoHost({ db }, guest, { partyId, userId: guest.id, coHost: true })).toEqual({
			ok: false,
			error: 'forbidden',
		})
	})
})

describe('setParticipates', () => {
	it('leaves an approved member out of the draw and back in', async () => {
		const { owner, partyId } = await createTestParty(db)
		for (const participates of [false, true]) {
			expect(await setParticipates({ db }, owner, { partyId, userId: owner.id, participates })).toEqual({
				ok: true,
				value: null,
			})
			expect((await getMember(db, partyId, owner.id))?.participates).toBe(participates)
		}
	})

	it('needs an approved member and an open party', async () => {
		const { owner, partyId } = await createTestParty(db)
		const pending = await addMember(db, partyId, { status: 'pending' })
		const guest = await addMember(db, partyId)
		expect(await setParticipates({ db }, owner, { partyId, userId: pending.id, participates: false })).toEqual({
			ok: false,
			error: 'not_approved',
		})

		await setPartyStatus(db, partyId, 'locked')
		expect(await setParticipates({ db }, owner, { partyId, userId: guest.id, participates: false })).toEqual({
			ok: false,
			error: 'party_not_open',
		})
		expect((await getMember(db, partyId, guest.id))?.participates).toBe(true)
	})

	it('is for owners only', async () => {
		const { partyId } = await createTestParty(db)
		const guest = await addMember(db, partyId)
		expect(await setParticipates({ db }, guest, { partyId, userId: guest.id, participates: false })).toEqual({
			ok: false,
			error: 'forbidden',
		})
	})
})
