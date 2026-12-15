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
// Who can't draw whom: hosts manage the pairs while the party is open; the draw, the database and
// drop-outs after the draw all keep them.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
	addMember,
	captureMailer,
	createPartyOf,
	emailOf,
	isOneLoop,
	pairingsOf,
	setPartyStatus,
	testDb,
} from '../../../tests/fixtures'
import { notExcluded } from '../../domain/gift-loop'
import type { Actor, PartyId, UserId } from '../../domain/types'
import { hasDbErrorCode } from '../../infrastructure/data/errors'
import { assignments, exclusions, parties } from '../../infrastructure/data/schema'
import { leaveParty } from '../membership/leave-party'
import { addExclusion } from './add-exclusion'
import { listExclusions } from './list-exclusions'
import { lockParty } from './lock-party'
import { removeExclusion } from './remove-exclusion'
import { runDraw } from './run-draw'

const BASE = 'http://localhost:8787'
const db = testDb()
const pairsIn = (partyId: PartyId) => db.select().from(exclusions).where(eq(exclusions.partyId, partyId)).all()
const drawDeps = () => ({ db, mailer: captureMailer().mailer, baseUrl: BASE })

async function draw(owner: Actor, partyId: PartyId) {
	await lockParty({ db }, owner, partyId)
	return runDraw(drawDeps(), owner, partyId)
}

describe('managing exclusions', () => {
	it('stores a pair once, whichever way round it was given', async () => {
		const { owner, partyId, guests } = await createPartyOf(db, 3)
		const [a, b] = [guests[0].id, guests[1].id]
		expect(await addExclusion({ db }, owner, { partyId, a, b })).toEqual({ ok: true, value: { added: true } })
		expect(await addExclusion({ db }, owner, { partyId, a: b, b: a })).toEqual({
			ok: true,
			value: { added: false },
		})
		expect(await pairsIn(partyId)).toHaveLength(1)

		const page = await listExclusions({ db }, owner, partyId)
		expect(page.ok && page.value.pairs.map((p) => [p.a.name, p.b.name].sort())).toEqual([['Guest 1', 'Guest 2']])
	})

	it('refuses the same person twice, and people outside the party', async () => {
		const { owner, partyId, guests } = await createPartyOf(db, 3)
		const outsider = (await createPartyOf(db, 2)).guests[0]
		expect(await addExclusion({ db }, owner, { partyId, a: guests[0].id, b: guests[0].id })).toEqual({
			ok: false,
			error: 'same_person',
		})
		expect(await addExclusion({ db }, owner, { partyId, a: guests[0].id, b: outsider.id })).toEqual({
			ok: false,
			error: 'member_not_found',
		})
		const pending = await addMember(db, partyId, { status: 'pending' })
		expect(await addExclusion({ db }, owner, { partyId, a: guests[0].id, b: pending.id })).toEqual({
			ok: false,
			error: 'member_not_found',
		})
	})

	it('is for hosts only: guests can neither see nor change them', async () => {
		const { partyId, guests } = await createPartyOf(db, 3)
		expect(await listExclusions({ db }, guests[0], partyId)).toEqual({ ok: false, error: 'forbidden' })
		expect(await addExclusion({ db }, guests[0], { partyId, a: guests[0].id, b: guests[1].id })).toEqual({
			ok: false,
			error: 'forbidden',
		})
	})

	it('changes only while the party is open', async () => {
		const { owner, partyId, guests } = await createPartyOf(db, 4)
		const [a, b, c] = guests.map((g) => g.id)
		await addExclusion({ db }, owner, { partyId, a, b })
		await lockParty({ db }, owner, partyId)
		expect(await addExclusion({ db }, owner, { partyId, a, b: c })).toEqual({ ok: false, error: 'party_not_open' })
		expect(await removeExclusion({ db }, owner, { partyId, a, b })).toEqual({ ok: false, error: 'party_not_open' })
		expect(await pairsIn(partyId)).toHaveLength(1)
		// And the database refuses a new pair while locked, whatever the app does.
		await expect(
			db.insert(exclusions).values({ partyId, userA: a < c ? a : c, userB: a < c ? c : a, createdAt: new Date() })
		).rejects.toSatisfy((err) => hasDbErrorCode(err, 'party_not_open'))
	})

	it('removes a pair while open', async () => {
		const { owner, partyId, guests } = await createPartyOf(db, 3)
		const [a, b] = [guests[0].id, guests[1].id]
		await addExclusion({ db }, owner, { partyId, a, b })
		expect(await removeExclusion({ db }, owner, { partyId, a: b, b: a })).toEqual({
			ok: true,
			value: { removed: true },
		})
		expect(await pairsIn(partyId)).toEqual([])
	})
})

describe('the draw with exclusions', () => {
	it('never pairs an excluded couple', async () => {
		for (let run = 0; run < 10; run++) {
			const { owner, partyId, everyone } = await createPartyOf(db, 6)
			const ids = everyone.map((p) => p.id)
			for (let i = 0; i < 6; i += 2) await addExclusion({ db }, owner, { partyId, a: ids[i], b: ids[i + 1] })
			expect((await draw(owner, partyId)).ok).toBe(true)
			const allowed = notExcluded(await pairsIn(partyId))
			const pairs = await pairingsOf(db, partyId)
			expect(isOneLoop(pairs, ids)).toBe(true)
			for (const [g, r] of pairs) expect(allowed(g, r)).toBe(true)
		}
	})

	it('refuses, writing nothing, when the exclusions leave no way to draw', async () => {
		const { owner, partyId, guests } = await createPartyOf(db, 3)
		await addExclusion({ db }, owner, { partyId, a: owner.id, b: guests[0].id })
		await addExclusion({ db }, owner, { partyId, a: owner.id, b: guests[1].id })
		expect(await draw(owner, partyId)).toEqual({ ok: false, error: 'no_valid_draw' })
		expect((await pairingsOf(db, partyId)).size).toBe(0)
		expect((await db.select().from(parties).where(eq(parties.id, partyId)).get())?.status).toBe('locked')
	})

	it('the database refuses an assignment between an excluded pair', async () => {
		const { owner, partyId, guests } = await createPartyOf(db, 3)
		await addExclusion({ db }, owner, { partyId, a: guests[0].id, b: guests[1].id })
		await setPartyStatus(db, partyId, 'locked')
		await expect(
			db
				.insert(assignments)
				.values({ partyId, giverId: guests[1].id, recipientId: guests[0].id, createdAt: new Date() })
		).rejects.toSatisfy((err) => hasDbErrorCode(err, 'invalid_assignment'))
	})
})

describe('dropping out with exclusions', () => {
	/**
	 * A drawn party of `size` where the person buying for the leaver is excluded from the leaver's
	 * recipient. In real life that's a couple the draw put either side of the leaver; here the pair
	 * is added after the draw, reopening the party for a moment (the trigger only allows it while open).
	 */
	async function conflictAfterDraw(size: number) {
		const party = await createPartyOf(db, size)
		await draw(party.owner, party.partyId)
		const pairs = await pairingsOf(db, party.partyId)
		const leaver = party.guests[0].id
		const santa = [...pairs].find(([, r]) => r === leaver)![0]
		const recipient = pairs.get(leaver)!
		await setPartyStatus(db, party.partyId, 'open')
		await addExclusion({ db }, party.owner, { partyId: party.partyId, a: santa, b: recipient })
		await setPartyStatus(db, party.partyId, 'drawn')
		return { ...party, pairs, leaver, santa }
	}

	it('repairs the loop, moving one person, when the takeover pair is excluded', async () => {
		const { partyId, everyone, guests, pairs: before, leaver, santa } = await conflictAfterDraw(6)
		const { sent, mailer } = captureMailer()
		const result = await leaveParty({ db, mailer, baseUrl: BASE }, guests[0], partyId)
		expect(result.ok && result.value.dropOut.kind).toBe('repair')

		const left = everyone.map((p) => p.id).filter((id) => id !== leaver)
		const after = await pairingsOf(db, partyId)
		expect(isOneLoop(after, left)).toBe(true)
		const allowed = notExcluded(await pairsIn(partyId))
		for (const [g, r] of after) expect(allowed(g, r)).toBe(true)
		// Exactly three people have a new recipient, and only they are emailed.
		const changed = left.filter((id) => before.get(id) !== after.get(id))
		expect(changed).toHaveLength(3)
		expect(changed).toContain(santa)
		expect(sent.map((e) => e.to).sort()).toEqual(
			changed.map((id) => emailOf({ id: id as UserId, role: 'user' })).sort()
		)
		expect(sent.every((e) => e.kind === 'recipient-changed')).toBe(true)
	})

	it('cancels the draw when no single move can keep the exclusions', async () => {
		// 4 people, one leaves: 3 left in a loop, and the only possible loops all break an exclusion.
		const { partyId, owner, everyone, guests, santa } = await conflictAfterDraw(4)
		const others = everyone.map((p) => p.id).filter((id) => id !== guests[0].id && id !== santa)
		await setPartyStatus(db, partyId, 'open')
		for (const other of others) await addExclusion({ db }, owner, { partyId, a: santa, b: other })
		await setPartyStatus(db, partyId, 'drawn')

		const { sent, mailer } = captureMailer()
		const result = await leaveParty({ db, mailer, baseUrl: BASE }, guests[0], partyId)
		expect(result.ok && result.value.dropOut).toMatchObject({ kind: 'cancel', reason: 'no_repair' })
		expect((await pairingsOf(db, partyId)).size).toBe(0)
		expect((await db.select().from(parties).where(eq(parties.id, partyId)).get())?.status).toBe('open')
		expect(sent.every((e) => e.kind === 'draw-cancelled' && e.text.includes("couldn't be fixed"))).toBe(true)
		expect(sent).toHaveLength(3)
	})
})
