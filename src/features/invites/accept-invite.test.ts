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
import {
	addMember,
	captureMailer,
	createTestParty,
	createUser,
	emailOf,
	getMember,
	inviteByEmail,
	setPartyStatus,
	testDb,
} from '../../../tests/fixtures'
import { invites } from '../../infrastructure/data/schema'
import { leaveParty } from '../membership/leave-party'
import { acceptInvite } from './accept-invite'
import { previewInvite } from './preview-invite'
import { revokeInvite } from './revoke-invite'

const db = testDb()

describe('acceptInvite', () => {
	it('makes a newcomer an approved member with the invite’s role, and marks the invite used', async () => {
		const { owner, partyId } = await createTestParty(db)
		const friend = await createUser(db)
		const token = await inviteByEmail(db, owner, partyId, emailOf(friend), 'owner')

		expect(await acceptInvite({ db }, friend, token)).toEqual({ ok: true, value: { partyId } })
		expect(await getMember(db, partyId, friend.id)).toMatchObject({
			role: 'owner',
			status: 'approved',
			participates: true,
			source: 'invite',
			approvedBy: owner.id,
		})
		const invite = await db.select().from(invites).where(eq(invites.partyId, partyId)).get()
		expect(invite).toMatchObject({ acceptedBy: friend.id, acceptedAt: expect.any(Date) as Date })
	})

	it('brings back someone who left, as a fresh approved member', async () => {
		const { owner, partyId } = await createTestParty(db)
		const friend = await addMember(db, partyId)
		await leaveParty({ db, mailer: captureMailer().mailer, baseUrl: 'http://localhost:8787' }, friend, partyId)
		expect((await getMember(db, partyId, friend.id))?.status).toBe('removed')

		const token = await inviteByEmail(db, owner, partyId, emailOf(friend))
		const back = new Date('2026-12-05T00:00:00Z')
		expect(await acceptInvite({ db, now: () => back }, friend, token)).toEqual({ ok: true, value: { partyId } })
		expect(await getMember(db, partyId, friend.id)).toMatchObject({
			role: 'guest',
			status: 'approved',
			participates: true,
			source: 'invite',
			removedAt: null,
			joinedAt: back,
			approvedAt: back,
		})
	})

	it('approves a pending member, and promotes (never demotes) existing members', async () => {
		const { owner, partyId } = await createTestParty(db)
		const pending = await addMember(db, partyId, { status: 'pending' })
		const guest = await addMember(db, partyId)
		const coHost = await addMember(db, partyId, { role: 'owner' })

		for (const [who, role] of [
			[pending, 'guest'],
			[guest, 'owner'],
			[coHost, 'guest'],
		] as const) {
			// Members can't normally be invited (sendInvites skips them), so insert the invite directly.
			const token = `direct-${who.id}`
			await db.insert(invites).values({
				id: crypto.randomUUID() as never,
				kind: 'party',
				partyId,
				role,
				email: emailOf(who),
				tokenHash: await (await import('../../infrastructure/security/tokens')).sha256Hex(token),
				invitedBy: owner.id,
				createdAt: new Date(),
				expiresAt: new Date(Date.now() + 86_400_000),
			})
			expect(await acceptInvite({ db }, who, token)).toEqual({ ok: true, value: { partyId } })
		}
		expect(await getMember(db, partyId, pending.id)).toMatchObject({
			status: 'approved',
			role: 'guest',
			source: 'invite',
		})
		expect(await getMember(db, partyId, guest.id)).toMatchObject({
			status: 'approved',
			role: 'owner',
			source: 'link',
		})
		expect(await getMember(db, partyId, coHost.id)).toMatchObject({ status: 'approved', role: 'owner' })
	})

	it('only works for the invited address', async () => {
		const { owner, partyId } = await createTestParty(db)
		const friend = await createUser(db)
		const someoneElse = await createUser(db)
		const token = await inviteByEmail(db, owner, partyId, emailOf(friend))
		expect(await acceptInvite({ db }, someoneElse, token)).toEqual({ ok: false, error: 'wrong_email' })
		expect(await getMember(db, partyId, someoneElse.id)).toBeUndefined()
	})

	it('refuses expired, revoked, unknown and used invites; accepting twice is fine', async () => {
		const { owner, partyId } = await createTestParty(db)
		const friend = await createUser(db)
		const other = await createUser(db)
		const token = await inviteByEmail(db, owner, partyId, emailOf(friend))

		const in15Days = new Date(Date.now() + 15 * 86_400_000)
		expect(await acceptInvite({ db, now: () => in15Days }, friend, token)).toEqual({ ok: false, error: 'expired' })
		expect(await acceptInvite({ db }, friend, 'nope')).toEqual({ ok: false, error: 'invalid_invite' })

		expect(await acceptInvite({ db }, friend, token)).toEqual({ ok: true, value: { partyId } })
		expect(await acceptInvite({ db }, friend, token)).toEqual({ ok: true, value: { partyId } })
		expect(await acceptInvite({ db }, other, token)).toEqual({ ok: false, error: 'invalid_invite' })

		const otherToken = await inviteByEmail(db, owner, partyId, emailOf(other))
		const [row] = await db
			.select()
			.from(invites)
			.where(eq(invites.email, emailOf(other)))
			.all()
		await revokeInvite({ db }, owner, { partyId, inviteId: row.id })
		expect(await acceptInvite({ db }, other, otherToken)).toEqual({ ok: false, error: 'invalid_invite' })
	})

	it('refuses once the party is locked', async () => {
		const { owner, partyId } = await createTestParty(db)
		const friend = await createUser(db)
		const token = await inviteByEmail(db, owner, partyId, emailOf(friend))
		await setPartyStatus(db, partyId, 'locked')
		expect(await acceptInvite({ db }, friend, token)).toEqual({ ok: false, error: 'party_not_open' })
		expect(await getMember(db, partyId, friend.id)).toBeUndefined()
	})

	it('accept racing a revoke: never a member with a cancelled invite', async () => {
		for (let i = 0; i < 5; i++) {
			const { owner, partyId } = await createTestParty(db)
			const friend = await createUser(db)
			const token = await inviteByEmail(db, owner, partyId, emailOf(friend))
			const [row] = await db.select().from(invites).where(eq(invites.partyId, partyId)).all()
			const [accepted, revoked] = await Promise.all([
				acceptInvite({ db }, friend, token),
				revokeInvite({ db }, owner, { partyId, inviteId: row.id }),
			])
			expect([accepted.ok, revoked.ok].filter(Boolean)).toHaveLength(1)
			expect((await getMember(db, partyId, friend.id))?.status === 'approved').toBe(accepted.ok)
		}
	})
})

describe('previewInvite', () => {
	it('describes the invite to anyone with the link, and whether the address matches', async () => {
		const { owner, partyId } = await createTestParty(db, 'Family Christmas')
		const friend = await createUser(db)
		const other = await createUser(db)
		const token = await inviteByEmail(db, owner, partyId, emailOf(friend), 'owner')

		expect(await previewInvite({ db }, null, token)).toEqual({
			ok: true,
			value: {
				partyId,
				partyName: 'Family Christmas',
				inviterName: 'Olive Owner',
				email: emailOf(friend),
				coHost: true,
				viewer: null,
			},
		})
		expect(await previewInvite({ db }, friend, token)).toMatchObject({
			ok: true,
			value: { viewer: { emailMatches: true, membership: null } },
		})
		expect(await previewInvite({ db }, other, token)).toMatchObject({
			ok: true,
			value: { viewer: { email: emailOf(other), emailMatches: false } },
		})
	})

	it('lets the member through after accepting; nobody else', async () => {
		const { owner, partyId } = await createTestParty(db)
		const friend = await createUser(db)
		const token = await inviteByEmail(db, owner, partyId, emailOf(friend))
		await acceptInvite({ db }, friend, token)
		expect(await previewInvite({ db }, friend, token)).toMatchObject({
			ok: true,
			value: { viewer: { membership: 'approved' } },
		})
		expect(await previewInvite({ db }, null, token)).toEqual({ ok: false, error: 'invalid_invite' })
	})

	it('reports expired invites and closed parties', async () => {
		const { owner, partyId } = await createTestParty(db)
		const token = await inviteByEmail(db, owner, partyId, 'someone@example.com')
		expect(await previewInvite({ db, now: () => new Date(Date.now() + 15 * 86_400_000) }, null, token)).toEqual({
			ok: false,
			error: 'expired',
		})
		await setPartyStatus(db, partyId, 'locked')
		expect(await previewInvite({ db }, null, token)).toEqual({ ok: false, error: 'party_not_open' })
	})
})

describe('acceptInvite, twice at once', () => {
	it('lets both tabs through when the invitee accepts in two at once', async () => {
		const { owner, partyId } = await createTestParty(db)
		const friend = await createUser(db)
		const token = await inviteByEmail(db, owner, partyId, emailOf(friend))
		const results = await Promise.all([acceptInvite({ db }, friend, token), acceptInvite({ db }, friend, token)])
		expect(results).toEqual([
			{ ok: true, value: { partyId } },
			{ ok: true, value: { partyId } },
		])
		expect((await getMember(db, partyId, friend.id))?.status).toBe('approved')
	})
})
