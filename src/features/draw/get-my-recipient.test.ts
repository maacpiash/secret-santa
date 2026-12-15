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
import { captureMailer, createPartyOf, createUser, testDb } from '../../../tests/fixtures'
import { user } from '../../infrastructure/data/auth-schema'
import { assignments, partyMembers } from '../../infrastructure/data/schema'
import type { Db } from '../../infrastructure/data/client'
import { getMyRecipient } from './get-my-recipient'
import { lockParty } from './lock-party'
import { runDraw } from './run-draw'

async function drawnPartyOf(
	db: Db,
	size: number,
	setup?: (party: Awaited<ReturnType<typeof createPartyOf>>) => Promise<void>
) {
	const party = await createPartyOf(db, size)
	await setup?.(party)
	await lockParty({ db }, party.owner, party.partyId)
	const drawn = await runDraw(
		{ db, mailer: captureMailer().mailer, baseUrl: 'http://localhost:8787' },
		party.owner,
		party.partyId
	)
	if (!drawn.ok) throw new Error(drawn.error)
	return party
}

describe('getMyRecipient', () => {
	const db = testDb()

	it('shows each participant their own recipient, and only theirs', async () => {
		const { partyId, everyone } = await drawnPartyOf(db, 4)
		const pairs = await db.select().from(assignments).where(eq(assignments.partyId, partyId)).all()
		const nameOf = async (id: string) =>
			(await db.select({ name: user.name }).from(user).where(eq(user.id, id)).get())!.name

		for (const person of everyone) {
			const result = await getMyRecipient({ db }, person, partyId)
			const mine = pairs.find((p) => p.giverId === person.id)!
			expect(result.ok && result.value.outcome).toEqual({
				kind: 'buying_for',
				name: await nameOf(mine.recipientId),
			})
		}
	})

	it('tells someone left out of the draw that they have nobody', async () => {
		const { partyId, guests } = await drawnPartyOf(db, 4, async ({ guests }) => {
			await db.update(partyMembers).set({ participates: false }).where(eq(partyMembers.userId, guests[0].id))
		})
		const result = await getMyRecipient({ db }, guests[0], partyId)
		expect(result.ok && result.value.outcome).toEqual({ kind: 'not_in_draw' })
	})

	it('says when your recipient has gone since the draw', async () => {
		const { partyId, owner } = await drawnPartyOf(db, 3)
		// What deleting the recipient's account does to the assignment (a manual fix, for now).
		await db.delete(assignments).where(eq(assignments.giverId, owner.id))
		const result = await getMyRecipient({ db }, owner, partyId)
		expect(result.ok && result.value.outcome).toEqual({ kind: 'no_recipient' })
	})

	it('says nothing before the draw', async () => {
		const { owner, partyId } = await createPartyOf(db, 3)
		expect(await getMyRecipient({ db }, owner, partyId)).toEqual({ ok: false, error: 'not_drawn' })
	})

	it("doesn't reveal anything to someone outside the party", async () => {
		const { partyId } = await drawnPartyOf(db, 3)
		expect(await getMyRecipient({ db }, await createUser(db), partyId)).toEqual({
			ok: false,
			error: 'party_not_found',
		})
	})
})
