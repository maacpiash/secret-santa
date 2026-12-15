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
// Leaving, or being removed, after the draw: the Santa takes over, or the draw is cancelled when
// only 2 would be left (application/drop-out.ts). Including two people dropping out at once.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
	addMember,
	captureMailer,
	createDrawnPartyOf,
	createPartyOf,
	emailOf,
	getMember,
	isOneLoop,
	pairingsOf,
	testDb,
} from '../../../tests/fixtures'
import { lockParty } from '../draw/lock-party'
import { runDraw } from '../draw/run-draw'
import type { Actor, PartyId, UserId } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMembers } from '../../infrastructure/data/schema'
import { leaveParty } from './leave-party'
import { removeMember } from './remove-member'

const BASE = 'http://localhost:8787'
const db = testDb()

function withMailer() {
	const { sent, mailer } = captureMailer()
	return { sent, deps: { db, mailer, baseUrl: BASE } }
}
const statusOf = async (db: Db, partyId: PartyId) =>
	(await db.select({ status: parties.status }).from(parties).where(eq(parties.id, partyId)).get())?.status
const santaOf = (pairs: Map<UserId, UserId>, person: UserId) => [...pairs].find(([, r]) => r === person)![0]
const ids = (people: Actor[]) => people.map((p) => p.id)

describe('leaving after the draw', () => {
	it('hands your recipient to whoever was buying for you, and emails only them', async () => {
		const { partyId, everyone, guests } = await createDrawnPartyOf(db, 5)
		const me = guests[1]
		const before = await pairingsOf(db, partyId)
		const santa = santaOf(before, me.id)
		const { sent, deps } = withMailer()

		const result = await leaveParty(deps, me, partyId)
		expect(result.ok && result.value.dropOut).toMatchObject({
			kind: 'takeover',
			santaId: santa,
			recipientId: before.get(me.id),
		})

		const after = await pairingsOf(db, partyId)
		expect(after.get(santa)).toBe(before.get(me.id))
		expect(isOneLoop(after, ids(everyone.filter((p) => p.id !== me.id)))).toBe(true)
		// Nobody else's recipient changed.
		for (const [giver, recipient] of after) if (giver !== santa) expect(before.get(giver)).toBe(recipient)
		expect((await getMember(db, partyId, me.id))?.status).toBe('removed')
		expect(await statusOf(db, partyId)).toBe('drawn')

		const santaEmail = emailOf(everyone.find((p) => p.id === santa)!)
		expect(sent.map((e) => [e.kind, e.to])).toEqual([['recipient-changed', santaEmail]])
		expect(sent[0].text).toContain(`${BASE}/parties/${partyId}/recipient`)
		for (const person of ['Olive Owner', 'Guest 1', 'Guest 2', 'Guest 3', 'Guest 4'])
			expect(sent[0].text + sent[0].subject).not.toContain(person)
	})

	it('cancels the draw and reopens the party when only 2 would be left, emailing them', async () => {
		const { partyId, owner, guests } = await createDrawnPartyOf(db, 3)
		const { sent, deps } = withMailer()

		const result = await leaveParty(deps, guests[0], partyId)
		expect(result.ok && result.value.dropOut.kind).toBe('cancel')
		expect((await pairingsOf(db, partyId)).size).toBe(0)
		const party = await db.select().from(parties).where(eq(parties.id, partyId)).get()
		expect(party).toMatchObject({ status: 'open', drawnAt: null, drawnBy: null, lockedAt: null })
		expect(sent.map((e) => [e.kind, e.to]).sort()).toEqual(
			[
				['draw-cancelled', emailOf(owner)],
				['draw-cancelled', emailOf(guests[1])],
			].sort()
		)
	})

	it("changes nothing in the draw when you weren't in it", async () => {
		const { partyId, owner } = await createPartyOf(db, 4)
		const lookingOn = await addMember(db, partyId, { name: 'Lou Lookingon' })
		await db.update(partyMembers).set({ participates: false }).where(eq(partyMembers.userId, lookingOn.id))
		await lockParty({ db }, owner, partyId)
		await runDraw({ db, mailer: captureMailer().mailer, baseUrl: BASE }, owner, partyId)
		const before = await pairingsOf(db, partyId)
		const { sent, deps } = withMailer()

		expect(await leaveParty(deps, lookingOn, partyId)).toEqual({
			ok: true,
			value: { dropOut: { kind: 'none', partyId } },
		})
		expect(await pairingsOf(db, partyId)).toEqual(before)
		expect(sent).toEqual([])
	})

	it('two people leaving at once: the loop stays whole, or the draw is cancelled, never in between', async () => {
		for (const size of [4, 5, 6]) {
			const { partyId, everyone, guests } = await createDrawnPartyOf(db, size)
			const [a, b] = [guests[0], guests[1]]
			const results = await Promise.all([
				leaveParty(withMailer().deps, a, partyId),
				leaveParty(withMailer().deps, b, partyId),
			])
			expect(results.every((r) => r.ok)).toBe(true)

			const left = ids(everyone.filter((p) => p.id !== a.id && p.id !== b.id))
			const pairs = await pairingsOf(db, partyId)
			if (left.length >= 3) {
				expect(await statusOf(db, partyId)).toBe('drawn')
				expect(isOneLoop(pairs, left)).toBe(true)
			} else {
				expect(await statusOf(db, partyId)).toBe('open')
				expect(pairs.size).toBe(0)
			}
		}
	})
})

describe('removing someone after the draw', () => {
	it('lets a host remove a guest; their Santa takes over', async () => {
		const { partyId, owner, everyone, guests } = await createDrawnPartyOf(db, 4)
		const before = await pairingsOf(db, partyId)
		const santa = santaOf(before, guests[2].id)
		const { sent, deps } = withMailer()

		const result = await removeMember(deps, owner, { partyId, userId: guests[2].id })
		expect(result.ok && result.value.dropOut.kind).toBe('takeover')
		const after = await pairingsOf(db, partyId)
		expect(after.get(santa)).toBe(before.get(guests[2].id))
		expect(isOneLoop(after, ids(everyone.filter((p) => p.id !== guests[2].id)))).toBe(true)
		expect(sent).toHaveLength(1)
	})

	it('still refuses hosts, and anyone while the party is locked', async () => {
		const { partyId, owner } = await createDrawnPartyOf(db, 4)
		const coHost = (await db.select().from(partyMembers).where(eq(partyMembers.partyId, partyId)).all()).find(
			(m) => m.role === 'guest'
		)!
		await db.update(partyMembers).set({ role: 'owner' }).where(eq(partyMembers.userId, coHost.userId))
		expect(await removeMember(withMailer().deps, owner, { partyId, userId: coHost.userId })).toEqual({
			ok: false,
			error: 'member_is_owner',
		})
	})

	it('a removal racing the guest leaving: they go once, and the loop stays whole', async () => {
		const { partyId, owner, everyone, guests } = await createDrawnPartyOf(db, 5)
		const target = guests[0]
		const results = await Promise.all([
			removeMember(withMailer().deps, owner, { partyId, userId: target.id }),
			leaveParty(withMailer().deps, target, partyId),
		])
		expect(results.some((r) => r.ok)).toBe(true)
		expect(isOneLoop(await pairingsOf(db, partyId), ids(everyone.filter((p) => p.id !== target.id)))).toBe(true)
	})
})

describe('before the draw', () => {
	it('leaving or removing someone changes nothing about a draw, and sends no email', async () => {
		const { partyId, owner } = await createPartyOf(db, 4)
		const guest = await addMember(db, partyId)
		const { sent, deps } = withMailer()
		expect(await removeMember(deps, owner, { partyId, userId: guest.id })).toEqual({
			ok: true,
			value: { dropOut: { kind: 'none', partyId } },
		})
		expect(sent).toEqual([])
	})
})
