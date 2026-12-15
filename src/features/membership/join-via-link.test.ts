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
import { sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
	addMember,
	createPartyWithShareLink,
	createUser,
	getMember,
	setPartyStatus,
	testDb,
} from '../../../tests/fixtures'
import type { PartyId } from '../../domain/types'
import { joinViaLink } from './join-via-link'
import { previewShareLink } from './preview-share-link'

describe('joinViaLink', () => {
	const db = testDb()

	it('adds the user as a pending guest from the link', async () => {
		const { partyId, token } = await createPartyWithShareLink(db)
		const friend = await createUser(db)

		expect(await joinViaLink({ db }, friend, token)).toEqual({ ok: true, value: { partyId, joined: true } })
		expect(await getMember(db, partyId, friend.id)).toMatchObject({
			role: 'guest',
			status: 'pending',
			participates: true,
			source: 'link',
			approvedAt: null,
		})
	})

	it('leaves existing members as they are', async () => {
		const { owner, partyId, token } = await createPartyWithShareLink(db)
		const guest = await addMember(db, partyId)

		expect(await joinViaLink({ db }, owner, token)).toEqual({ ok: true, value: { partyId, joined: false } })
		expect(await joinViaLink({ db }, guest, token)).toEqual({ ok: true, value: { partyId, joined: false } })
		expect(await getMember(db, partyId, owner.id)).toMatchObject({ role: 'owner', status: 'approved' })
		expect(await getMember(db, partyId, guest.id)).toMatchObject({ role: 'guest', status: 'approved' })
	})

	it("doesn't let a removed member back in", async () => {
		const { partyId, token } = await createPartyWithShareLink(db)
		const removed = await addMember(db, partyId, { status: 'removed' })
		expect(await joinViaLink({ db }, removed, token)).toEqual({ ok: false, error: 'removed' })
		expect((await getMember(db, partyId, removed.id))?.status).toBe('removed')
	})

	it('refuses unknown links and closed parties', async () => {
		const { partyId, token } = await createPartyWithShareLink(db)
		const friend = await createUser(db)
		expect(await joinViaLink({ db }, friend, 'not-a-real-token')).toEqual({ ok: false, error: 'invalid_link' })

		await setPartyStatus(db, partyId, 'locked')
		expect(await joinViaLink({ db }, friend, token)).toEqual({ ok: false, error: 'party_not_open' })
		expect(await getMember(db, partyId, friend.id)).toBeUndefined()
	})

	it('join racing a lock: exactly one wins', async () => {
		// The lock statement from data-model.md, as lockParty (features/draw) runs it, minus the access check. It refuses while
		// anyone is pending, so either the join lands first and blocks the lock, or the lock lands
		// first and the join finds the party closed. Never both.
		const lock = (partyId: PartyId) =>
			db.all<{ id: string }>(sql`
        UPDATE parties SET status = 'locked', locked_at = ${Date.now()}
         WHERE id = ${partyId} AND status = 'open'
           AND NOT EXISTS (SELECT 1 FROM party_members WHERE party_id = ${partyId} AND status = 'pending')
        RETURNING id`)

		for (let i = 0; i < 5; i++) {
			const { partyId, token } = await createPartyWithShareLink(db)
			const friend = await createUser(db)
			const [joined, locked] = await Promise.all([joinViaLink({ db }, friend, token), lock(partyId)])
			expect([joined.ok, locked.length === 1].filter(Boolean)).toHaveLength(1)
		}
	})
})

describe('previewShareLink', () => {
	const db = testDb()

	it('shows the party name to anyone with a working link', async () => {
		const { partyId, token } = await createPartyWithShareLink(db, 'Family Christmas')
		expect(await previewShareLink({ db }, null, token)).toEqual({
			ok: true,
			value: { partyId, name: 'Family Christmas', membership: null },
		})
		const stranger = await createUser(db)
		expect(await previewShareLink({ db }, stranger, token)).toMatchObject({ ok: true, value: { membership: null } })
	})

	it("reports the viewer's membership, even once the party is locked", async () => {
		const { partyId, token } = await createPartyWithShareLink(db)
		const pending = await addMember(db, partyId, { status: 'pending' })
		const removed = await addMember(db, partyId, { status: 'removed' })
		expect(await previewShareLink({ db }, pending, token)).toMatchObject({
			ok: true,
			value: { membership: 'pending' },
		})
		expect(await previewShareLink({ db }, removed, token)).toMatchObject({
			ok: true,
			value: { membership: 'removed' },
		})

		await setPartyStatus(db, partyId, 'locked')
		expect(await previewShareLink({ db }, pending, token)).toMatchObject({
			ok: true,
			value: { membership: 'pending' },
		})
		expect(await previewShareLink({ db }, null, token)).toEqual({ ok: false, error: 'party_not_open' })
		expect(await previewShareLink({ db }, removed, token)).toEqual({ ok: false, error: 'party_not_open' })
	})

	it('treats unknown links as invalid', async () => {
		expect(await previewShareLink({ db }, null, 'nope')).toEqual({ ok: false, error: 'invalid_link' })
	})
})
