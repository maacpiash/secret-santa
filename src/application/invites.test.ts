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
// The invite lifecycle both kinds share (party and organiser invites), against local D1. The
// features' own tests cover who may do what, the emails, and what accepting grants.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { createTestParty, createUser, emailOf, setPartyStatus, testDb } from '../../tests/fixtures'
import { inviteExpiresAt } from '../domain/invite-expiry'
import type { InviteId } from '../domain/types'
import { invites } from '../infrastructure/data/schema'
import { sha256Hex } from '../infrastructure/security/tokens'
import {
	acceptGuard,
	checkAccept,
	issueInvites,
	liveInviteAddress,
	reissueInvite,
	revokeOpenInvite,
	type InviteScope,
} from './invites'

const db = testDb()
const DAY = 24 * 60 * 60 * 1000
const T0 = new Date('2026-12-01T00:00:00Z')
const address = (name: string) => `${name}-${crypto.randomUUID()}@example.test`
const rowOf = (id: InviteId) => db.select().from(invites).where(eq(invites.id, id)).get()

/** A party, its owner, and one invite issued at T0. */
async function partyInvite(email = address('guest')) {
	const { owner, partyId } = await createTestParty(db)
	const scope: InviteScope = { kind: 'party', partyId }
	const { issued } = await issueInvites(
		db,
		{ ...scope, role: 'guest' },
		{ emails: [email], invitedBy: owner.id, at: T0 }
	)
	return { owner, partyId, scope, email, invite: issued[0] }
}

describe('issueInvites', () => {
	it('stores one invite per address, with only the hash of its link', async () => {
		const { owner, partyId } = await createTestParty(db)
		const emails = [address('ann'), address('bob')]
		let n = 0
		const result = await issueInvites(
			db,
			{ kind: 'party', partyId, role: 'owner' },
			{ emails, invitedBy: owner.id, at: T0, newToken: () => `tok-${partyId}-${n++}` }
		)
		expect(result.alreadyInvited).toEqual([])
		expect(result.issued.map(i => [i.email, i.token, i.expiresAt])).toEqual([
			[emails[0], `tok-${partyId}-0`, inviteExpiresAt(T0)],
			[emails[1], `tok-${partyId}-1`, inviteExpiresAt(T0)],
		])
		expect(await rowOf(result.issued[0].id)).toMatchObject({
			kind: 'party',
			partyId,
			role: 'owner',
			email: emails[0],
			tokenHash: await sha256Hex(`tok-${partyId}-0`),
		})
	})

	it('skips an address with a live invite, and renews an expired one in place', async () => {
		const { owner, scope, email, invite } = await partyInvite()
		const target = { ...scope, role: 'guest' as const }

		const again = await issueInvites(db, target, { emails: [email], invitedBy: owner.id, at: T0 })
		expect(again).toEqual({ issued: [], alreadyInvited: [email] })

		const later = new Date(T0.getTime() + 15 * DAY)
		const renewed = await issueInvites(db, target, { emails: [email], invitedBy: owner.id, at: later })
		expect(renewed.issued.map(i => i.id)).toEqual([invite.id]) // the same invite, a new link
		const row = await rowOf(invite.id)
		expect(row?.expiresAt).toEqual(inviteExpiresAt(later))
		expect(row?.tokenHash).toBe(await sha256Hex(renewed.issued[0].token))
	})

	it('issues one invite when two sends race', async () => {
		const { owner, partyId } = await createTestParty(db)
		const email = address('race')
		const send = () =>
			issueInvites(
				db,
				{ kind: 'party', partyId, role: 'guest' },
				{ emails: [email], invitedBy: owner.id, at: T0 }
			)
		const results = await Promise.all([send(), send()])
		expect(results.flatMap(r => r.issued)).toHaveLength(1)
		expect(results.flatMap(r => r.alreadyInvited)).toEqual([email])
	})

	it('keeps party and organiser invites, and different parties, apart', async () => {
		const { owner, email } = await partyInvite()
		const other = await createTestParty(db)
		const elsewhere = await issueInvites(
			db,
			{ kind: 'party', partyId: other.partyId, role: 'guest' },
			{ emails: [email], invitedBy: other.owner.id, at: T0 }
		)
		const organiser = await issueInvites(
			db,
			{ kind: 'organiser' },
			{ emails: [email], invitedBy: owner.id, at: T0 }
		)
		expect(elsewhere.issued).toHaveLength(1)
		expect(organiser.issued).toHaveLength(1)
		expect(await rowOf(organiser.issued[0].id)).toMatchObject({ kind: 'organiser', partyId: null, role: null })
	})
})

describe('reissueInvite and revokeOpenInvite', () => {
	it('resending gives a new link and expiry; the old link stops working', async () => {
		const { owner, scope, email, invite } = await partyInvite()
		const t1 = new Date(T0.getTime() + DAY)
		const fresh = await reissueInvite(db, scope, invite.id, {
			invitedBy: owner.id,
			at: t1,
			newToken: () => 'fresh',
		})
		expect(fresh).toEqual({ email, role: 'guest', token: 'fresh', expiresAt: inviteExpiresAt(t1) })
		expect(await liveInviteAddress(db, invite.token, t1)).toBeNull()
		expect(await liveInviteAddress(db, 'fresh', t1)).toBe(email)
	})

	it('revokes an open invite once; neither works on it afterwards', async () => {
		const { owner, scope, invite } = await partyInvite()
		expect(await revokeOpenInvite(db, scope, invite.id, T0)).toBe(true)
		expect(await revokeOpenInvite(db, scope, invite.id, T0)).toBe(false)
		expect(await reissueInvite(db, scope, invite.id, { invitedBy: owner.id, at: T0 })).toBeNull()
		expect(await liveInviteAddress(db, invite.token, T0)).toBeNull()
	})

	it('only touch invites in their scope', async () => {
		const { owner, invite } = await partyInvite()
		const other = await createTestParty(db)
		for (const scope of [{ kind: 'party', partyId: other.partyId }, { kind: 'organiser' }] as const) {
			expect(await reissueInvite(db, scope, invite.id, { invitedBy: owner.id, at: T0 })).toBeNull()
			expect(await revokeOpenInvite(db, scope, invite.id, T0)).toBe(false)
		}
		expect((await rowOf(invite.id))?.revokedAt).toBeNull()
	})
})

describe('accepting', () => {
	it('checks the invite: revoked, used by someone else, expired, or for another address', async () => {
		const friend = await createUser(db)
		const other = await createUser(db)
		const { scope, invite } = await partyInvite(emailOf(friend))
		const row = (await rowOf(invite.id))!
		const in15Days = new Date(T0.getTime() + 15 * DAY)

		expect(await checkAccept(db, row, friend.id, T0)).toBe('accept')
		expect(await checkAccept(db, row, other.id, T0)).toBe('wrong_email')
		expect(await checkAccept(db, row, friend.id, in15Days)).toBe('expired')
		expect(await checkAccept(db, { ...row, acceptedAt: T0, acceptedBy: friend.id }, friend.id, T0)).toBe('already')
		expect(await checkAccept(db, { ...row, acceptedAt: T0, acceptedBy: friend.id }, other.id, T0)).toBe(
			'invalid_invite'
		)
		await revokeOpenInvite(db, scope, invite.id, T0)
		expect(await checkAccept(db, (await rowOf(invite.id))!, friend.id, T0)).toBe('invalid_invite')
	})

	it('the guard records an acceptance once, and never once the invite stops being live', async () => {
		const friend = await createUser(db)
		const { invite } = await partyInvite(emailOf(friend))
		const at = new Date(T0.getTime() + DAY)
		const run = async (when: Date) => (await acceptGuard(db, invite.id, friend.id, when).markAccepted).length

		expect(await run(new Date(T0.getTime() + 15 * DAY))).toBe(0) // expired
		expect(await run(at)).toBe(1)
		expect(await run(at)).toBe(0) // already accepted
		expect(await rowOf(invite.id)).toMatchObject({ acceptedAt: at, acceptedBy: friend.id })

		const revoked = await partyInvite()
		await revokeOpenInvite(db, revoked.scope, revoked.invite.id, T0)
		expect((await acceptGuard(db, revoked.invite.id, friend.id, at).markAccepted).length).toBe(0)
	})
})

describe('liveInviteAddress', () => {
	it('gives the address while the link works, and the party is open', async () => {
		const { partyId, email, invite } = await partyInvite()
		expect(await liveInviteAddress(db, invite.token, T0)).toBe(email)
		expect(await liveInviteAddress(db, invite.token, new Date(T0.getTime() + 15 * DAY))).toBeNull()
		expect(await liveInviteAddress(db, 'not-a-token', T0)).toBeNull()
		await setPartyStatus(db, partyId, 'locked')
		expect(await liveInviteAddress(db, invite.token, T0)).toBeNull()
	})

	it('gives an organiser invite’s address too', async () => {
		const owner = await createUser(db)
		const email = address('organiser')
		const { issued } = await issueInvites(
			db,
			{ kind: 'organiser' },
			{ emails: [email], invitedBy: owner.id, at: T0 }
		)
		expect(await liveInviteAddress(db, issued[0].token, T0)).toBe(email)
	})
})
