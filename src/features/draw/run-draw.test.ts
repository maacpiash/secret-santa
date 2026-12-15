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
import { addMember, captureMailer, createPartyOf, emailOf, getMember, testDb } from '../../../tests/fixtures'
import type { Actor, PartyId } from '../../domain/types'
import { assignments, parties, partyMembers } from '../../infrastructure/data/schema'
import type { Db } from '../../infrastructure/data/client'
import { lockParty } from './lock-party'
import { runDraw } from './run-draw'
import { unlockParty } from './unlock-party'

const BASE = 'http://localhost:8787'

// Tests may read every pairing; the app never does (get-my-recipient.ts reads one row).
const pairingsOf = (db: Db, partyId: PartyId) =>
	db.select().from(assignments).where(eq(assignments.partyId, partyId)).all()

async function lockedPartyOf(db: Db, size: number) {
	const party = await createPartyOf(db, size)
	const locked = await lockParty({ db }, party.owner, party.partyId)
	if (!locked.ok) throw new Error(locked.error)
	return party
}

function draw(db: Db, actor: Actor, partyId: PartyId) {
	const { sent, mailer } = captureMailer()
	return runDraw({ db, mailer, baseUrl: BASE }, actor, partyId).then((result) => ({ result, sent }))
}

describe('runDraw', () => {
	const db = testDb()

	it('draws one loop through everyone in the draw and marks the party drawn', async () => {
		const { owner, partyId, everyone } = await lockedPartyOf(db, 5)
		const { result } = await draw(db, owner, partyId)
		expect(result).toEqual({ ok: true, value: { participants: 5 } })

		const pairs = await pairingsOf(db, partyId)
		const ids = everyone.map((p) => p.id).sort()
		expect(pairs.map((p) => p.giverId).sort()).toEqual(ids)
		expect(pairs.map((p) => p.recipientId).sort()).toEqual(ids)
		expect(pairs.every((p) => p.giverId !== p.recipientId)).toBe(true)
		// One loop: following the gifts from anyone visits all 5 before coming back.
		const next = new Map(pairs.map((p) => [p.giverId, p.recipientId]))
		let at = owner.id
		const visited = new Set()
		do {
			visited.add(at)
			at = next.get(at)!
		} while (at !== owner.id)
		expect(visited.size).toBe(5)

		const party = await db.select().from(parties).where(eq(parties.id, partyId)).get()
		expect(party).toMatchObject({ status: 'drawn', drawnBy: owner.id })
		expect(party?.drawnAt).toBeInstanceOf(Date)
	})

	it('leaves out people who are out of the draw, or were removed', async () => {
		const { owner, partyId, guests } = await createPartyOf(db, 4)
		const removed = await addMember(db, partyId, { status: 'removed' })
		await db.update(partyMembers).set({ participates: false }).where(eq(partyMembers.userId, guests[0].id))
		await lockParty({ db }, owner, partyId)

		const { result } = await draw(db, owner, partyId)
		expect(result).toEqual({ ok: true, value: { participants: 3 } })
		const people = new Set((await pairingsOf(db, partyId)).flatMap((p) => [p.giverId, p.recipientId]))
		expect(people.has(guests[0].id)).toBe(false)
		expect(people.has(removed.id)).toBe(false)
	})

	it('emails each participant a link to their reveal page, naming nobody', async () => {
		const { owner, partyId, everyone } = await lockedPartyOf(db, 4)
		const { sent } = await draw(db, owner, partyId)

		expect(sent.map((e) => e.to).sort()).toEqual(everyone.map(emailOf).sort())
		for (const email of sent) {
			expect(email.kind).toBe('draw')
			expect(email.from).toEqual({ localPart: 'office-party', name: 'Office party' })
			expect(email.text).toContain(`${BASE}/parties/${partyId}/recipient`)
			for (const name of ['Olive Owner', 'Guest 1', 'Guest 2', 'Guest 3']) {
				expect(email.subject + email.text + email.html).not.toContain(name)
			}
		}
	})

	it('works for parties bigger than one insert statement can hold', async () => {
		const { owner, partyId } = await lockedPartyOf(db, 31)
		const { result } = await draw(db, owner, partyId)
		expect(result.ok).toBe(true)
		expect(await pairingsOf(db, partyId)).toHaveLength(31)
	})

	it('needs a locked party', async () => {
		const { owner, partyId } = await createPartyOf(db, 3)
		const { result, sent } = await draw(db, owner, partyId)
		expect(result).toEqual({ ok: false, error: 'party_not_locked' })
		expect(sent).toEqual([])
		expect(await pairingsOf(db, partyId)).toEqual([])
	})

	it('needs at least 3 people in the draw', async () => {
		const { owner, partyId } = await lockedPartyOf(db, 2)
		const { result } = await draw(db, owner, partyId)
		expect(result).toEqual({ ok: false, error: 'not_enough_participants' })
		expect(await pairingsOf(db, partyId)).toEqual([])
	})

	it('is for hosts only', async () => {
		const { partyId, guests } = await lockedPartyOf(db, 3)
		const { result } = await draw(db, guests[0], partyId)
		expect(result).toEqual({ ok: false, error: 'forbidden' })
	})

	it('drawing again changes nothing and emails nobody', async () => {
		const { owner, partyId } = await lockedPartyOf(db, 3)
		await draw(db, owner, partyId)
		const before = await pairingsOf(db, partyId)
		const { result, sent } = await draw(db, owner, partyId)
		expect(result).toEqual({ ok: false, error: 'already_drawn' })
		expect(sent).toEqual([])
		expect(await pairingsOf(db, partyId)).toEqual(before)
	})

	it('two hosts drawing at once: exactly one draw is written', async () => {
		const { owner, partyId } = await createPartyOf(db, 5)
		const coHost = await addMember(db, partyId, { role: 'owner', name: 'Co Host' })
		await lockParty({ db }, owner, partyId)

		const [a, b] = await Promise.all([draw(db, owner, partyId), draw(db, coHost, partyId)])
		const results = [a.result, b.result]
		expect(results.filter((r) => r.ok)).toHaveLength(1)
		expect(results.filter((r) => !r.ok && r.error === 'already_drawn')).toHaveLength(1)
		expect(a.sent.length + b.sent.length).toBe(6) // one set of emails
		expect(await pairingsOf(db, partyId)).toHaveLength(6)
	})

	it('an unlock racing the draw: either it drew, or nothing was written', async () => {
		for (let i = 0; i < 5; i++) {
			const { owner, partyId } = await lockedPartyOf(db, 3)
			const [{ result }] = await Promise.all([draw(db, owner, partyId), unlockParty({ db }, owner, partyId)])
			const status = (
				await db.select({ status: parties.status }).from(parties).where(eq(parties.id, partyId)).get()
			)?.status
			const pairs = await pairingsOf(db, partyId)
			if (result.ok) expect([status, pairs.length]).toEqual(['drawn', 3])
			else expect([status, pairs.length]).toEqual(['open', 0])
		}
	})

	it('keeps who was in the draw frozen afterwards', async () => {
		const { owner, partyId, guests } = await lockedPartyOf(db, 3)
		await draw(db, owner, partyId)
		await expect(
			db.update(partyMembers).set({ participates: false }).where(eq(partyMembers.userId, guests[0].id))
		).rejects.toThrow()
		expect((await getMember(db, partyId, guests[0].id))?.participates).toBe(true)
	})
})
