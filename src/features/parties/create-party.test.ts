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
import { createUser, testDb } from '../../../tests/fixtures'
import type { Actor, UserId } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import { parties, partyMembers } from '../../infrastructure/data/schema'
import { createParty } from './create-party'

describe('createParty', () => {
	const db = testDb()
	const details = { name: 'Office party', budgetCents: 5000, swapDate: null, emailName: 'office-party' }

	it.each(['admin', 'organiser'] as const)('lets an %s create a party and makes them its owner', async (role) => {
		// There's only one admin allowed; reuse it if an earlier test already made it.
		const actor = role === 'admin' ? await adminActor() : await createUser(db, role)
		const now = new Date('2026-12-01T10:00:00Z')
		const result = await createParty({ db, now: () => now }, actor, details)
		expect(result.ok).toBe(true)
		if (!result.ok) return

		const party = await db.select().from(parties).where(eq(parties.id, result.value.partyId)).get()
		expect(party).toMatchObject({
			...details,
			status: 'open',
			currency: 'AUD',
			createdBy: actor.id,
			joinTokenHash: null,
			createdAt: now,
		})

		const members = await db.select().from(partyMembers).where(eq(partyMembers.partyId, result.value.partyId)).all()
		expect(members).toEqual([
			expect.objectContaining({
				userId: actor.id,
				role: 'owner',
				status: 'approved',
				source: 'creator',
				approvedBy: actor.id,
			}),
		])
	})

	it('refuses plain users and writes nothing', async () => {
		const actor = await createUser(db, 'user')
		expect(await createParty({ db }, actor, details)).toEqual({ ok: false, error: 'forbidden' })
		expect(await db.select().from(parties).where(eq(parties.createdBy, actor.id)).all()).toEqual([])
	})

	async function adminActor(): Promise<Actor> {
		const existing = await db.select({ id: user.id }).from(user).where(eq(user.role, 'admin')).get()
		return existing ? { id: existing.id as UserId, role: 'admin' } : createUser(db, 'admin')
	}
})
