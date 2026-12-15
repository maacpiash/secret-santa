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
	inviteByEmail,
	setPartyStatus,
	testDb,
} from '../../../tests/fixtures'
import type { PartyId, UserId } from '../../domain/types'
import { account, session, user } from '../../infrastructure/data/auth-schema'
import { assignments, exclusions, invites, parties, partyMembers } from '../../infrastructure/data/schema'
import { deleteAccount, previewDeleteAccount } from './delete-account'

const db = testDb()
const deps = () => ({ db, mailer: captureMailer().mailer, baseUrl: 'http://localhost:8787' })
const partyExists = async (id: PartyId) => !!(await db.select().from(parties).where(eq(parties.id, id)).get())
const membersOf = async (id: PartyId) =>
	(await db.select({ userId: partyMembers.userId }).from(partyMembers).where(eq(partyMembers.partyId, id)).all()).map(
		(m) => m.userId
	)

describe('deleteAccount', () => {
	it('deletes parties the account created, for everyone in them', async () => {
		const { owner, partyId } = await createTestParty(db, 'Mine')
		const guest = await addMember(db, partyId)
		await inviteByEmail(db, owner, partyId, 'pending@example.com')

		expect(await deleteAccount(deps(), owner)).toEqual({ ok: true, value: { dropOuts: [] } })
		expect(await partyExists(partyId)).toBe(false)
		expect(await db.select().from(invites).where(eq(invites.partyId, partyId)).all()).toEqual([])
		// The guest's account is untouched.
		expect(await db.select().from(user).where(eq(user.id, guest.id)).get()).toBeDefined()
	})

	it("removes a guest from other people's parties, which carry on", async () => {
		const { owner, partyId } = await createTestParty(db)
		const me = await addMember(db, partyId)
		await deleteAccount(deps(), me)
		expect(await partyExists(partyId)).toBe(true)
		expect(await membersOf(partyId)).toEqual([owner.id])
	})

	it('removes a co-host, hands their invites to another host, and clears "approved by"', async () => {
		const { owner, partyId } = await createTestParty(db)
		const me = await addMember(db, partyId, { role: 'owner' })
		const guest = await addMember(db, partyId)
		await db.update(partyMembers).set({ approvedBy: me.id }).where(eq(partyMembers.userId, guest.id))
		await inviteByEmail(db, me, partyId, 'friend@example.com')

		await deleteAccount(deps(), me)
		expect(await partyExists(partyId)).toBe(true)
		expect((await membersOf(partyId)).sort()).toEqual([owner.id, guest.id].sort())
		const invite = await db.select().from(invites).where(eq(invites.partyId, partyId)).get()
		expect(invite?.invitedBy).toBe(owner.id)
		expect(invite?.revokedAt).toBeNull()
		expect(
			(await db.select().from(partyMembers).where(eq(partyMembers.userId, guest.id)).get())?.approvedBy
		).toBeNull()
	})

	it("deletes a party someone else created when this account is its only host (it couldn't be run)", async () => {
		const { owner, partyId } = await createTestParty(db)
		const me = await addMember(db, partyId, { role: 'owner' })
		await db.update(partyMembers).set({ status: 'removed', role: 'guest' }).where(eq(partyMembers.userId, owner.id))
		expect((await previewDeleteAccount({ db }, me)).partiesDeleted.map((p) => p.id)).toEqual([partyId])

		await deleteAccount(deps(), me)
		expect(await partyExists(partyId)).toBe(false)
	})

	it('in a drawn party, hands their recipient to whoever was buying for them, and emails that Santa', async () => {
		const { owner, partyId } = await createTestParty(db)
		const [me, a, b] = [await addMember(db, partyId), await addMember(db, partyId), await addMember(db, partyId)]
		await setPartyStatus(db, partyId, 'locked')
		const pairs: [UserId, UserId][] = [
			[owner.id, me.id],
			[me.id, a.id],
			[a.id, b.id],
			[b.id, owner.id],
		]
		for (const [giverId, recipientId] of pairs) {
			await db.insert(assignments).values({ partyId, giverId, recipientId, createdAt: new Date() })
		}
		await db.update(parties).set({ status: 'drawn', drawnBy: owner.id }).where(eq(parties.id, partyId))

		const { sent, mailer } = captureMailer()
		const result = await deleteAccount({ db, mailer, baseUrl: 'http://localhost:8787' }, me)
		expect(result.ok && result.value.dropOuts.map((d) => d.kind)).toEqual(['takeover'])
		const left = await db.select().from(assignments).where(eq(assignments.partyId, partyId)).all()
		expect(left.map((r) => `${r.giverId}→${r.recipientId}`).sort()).toEqual(
			[`${owner.id}→${a.id}`, `${a.id}→${b.id}`, `${b.id}→${owner.id}`].sort()
		)
		expect(sent.map((e) => [e.kind, e.to])).toEqual([['recipient-changed', emailOf(owner)]])
	})

	it('in a drawn party of 3, cancels the draw and reopens the party', async () => {
		const { owner, partyId } = await createTestParty(db)
		const [me, a] = [await addMember(db, partyId), await addMember(db, partyId)]
		await setPartyStatus(db, partyId, 'locked')
		const pairs: [UserId, UserId][] = [
			[owner.id, me.id],
			[me.id, a.id],
			[a.id, owner.id],
		]
		for (const [giverId, recipientId] of pairs) {
			await db.insert(assignments).values({ partyId, giverId, recipientId, createdAt: new Date() })
		}
		await db.update(parties).set({ status: 'drawn', drawnBy: owner.id }).where(eq(parties.id, partyId))

		const { sent, mailer } = captureMailer()
		await deleteAccount({ db, mailer, baseUrl: 'http://localhost:8787' }, me)
		expect(await db.select().from(assignments).where(eq(assignments.partyId, partyId)).all()).toEqual([])
		expect((await db.select().from(parties).where(eq(parties.id, partyId)).get())?.status).toBe('open')
		expect(sent.map((e) => [e.kind, e.to]).sort()).toEqual(
			[
				['draw-cancelled', emailOf(a)],
				['draw-cancelled', emailOf(owner)],
			].sort()
		)
	})

	it('takes their exclusions with them', async () => {
		const { partyId } = await createTestParty(db)
		const [me, other] = [await addMember(db, partyId), await addMember(db, partyId)]
		const [userA, userB] = me.id < other.id ? [me.id, other.id] : [other.id, me.id]
		await db.insert(exclusions).values({ partyId, userA, userB, createdAt: new Date() })
		await deleteAccount(deps(), me)
		expect(await db.select().from(exclusions).where(eq(exclusions.partyId, partyId)).all()).toEqual([])
		expect(await partyExists(partyId)).toBe(true)
	})

	it('deletes the user, their sessions and linked accounts, and invites they accepted', async () => {
		const { owner, partyId } = await createTestParty(db)
		const me = await createUser(db)
		const now = new Date()
		await db.insert(session).values({
			id: crypto.randomUUID(),
			token: crypto.randomUUID(),
			userId: me.id,
			expiresAt: new Date(Date.now() + 1e6),
			createdAt: now,
			updatedAt: now,
		})
		await db.insert(account).values({
			id: crypto.randomUUID(),
			accountId: `g-${me.id}`,
			providerId: 'google',
			userId: me.id,
			createdAt: now,
			updatedAt: now,
		})
		await inviteByEmail(db, owner, partyId, `${me.id}@example.test`)
		await db.update(invites).set({ acceptedAt: now, acceptedBy: me.id }).where(eq(invites.partyId, partyId))

		await deleteAccount(deps(), me)
		expect(await db.select().from(user).where(eq(user.id, me.id)).get()).toBeUndefined()
		expect(await db.select().from(session).where(eq(session.userId, me.id)).all()).toEqual([])
		expect(await db.select().from(account).where(eq(account.userId, me.id)).all()).toEqual([])
		expect(await db.select().from(invites).where(eq(invites.partyId, partyId)).all()).toEqual([])
	})

	it("doesn't delete the platform owner", async () => {
		const admin = { ...(await createUser(db, 'user')), role: 'admin' as const }
		expect(await deleteAccount(deps(), admin)).toEqual({ ok: false, error: 'platform_owner' })
		expect(await db.select().from(user).where(eq(user.id, admin.id)).get()).toBeDefined()
	})
})

describe('previewDeleteAccount', () => {
	it('splits parties into deleted and left, with their status', async () => {
		const mine = await createTestParty(db, 'A mine')
		const theirs = await createTestParty(db, 'B theirs')
		await db.insert(partyMembers).values({
			partyId: theirs.partyId,
			userId: mine.owner.id,
			role: 'guest',
			status: 'approved',
			source: 'link',
			joinedAt: new Date(),
		})
		await setPartyStatus(db, theirs.partyId, 'locked')

		expect(await previewDeleteAccount({ db }, mine.owner)).toEqual({
			partiesDeleted: [{ id: mine.partyId, name: 'A mine' }],
			partiesLeft: [{ id: theirs.partyId, name: 'B theirs', status: 'locked' }],
		})
	})
})
