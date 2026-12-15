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
// Hosts mark two people as unable to draw each other (both ways), while the party is open.
import { and, eq, inArray } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, PartyId, Result, UserId } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { hasDbErrorCode } from '../../infrastructure/data/errors'
import { exclusions, partyMembers } from '../../infrastructure/data/schema'

export type ExclusionInput = { partyId: PartyId; a: UserId; b: UserId }
export type AddExclusionError = PartyAccessError | 'party_not_open' | 'same_person' | 'member_not_found'

/** `added` is false when the pair was already there. */
export async function addExclusion(
	{ db, now = () => new Date() }: { db: Db; now?: () => Date },
	actor: Actor,
	{ partyId, a, b }: ExclusionInput
): Promise<Result<{ added: boolean }, AddExclusionError>> {
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access
	if (access.value.partyStatus !== 'open') return { ok: false, error: 'party_not_open' }
	if (a === b) return { ok: false, error: 'same_person' }

	const members = await db
		.select({ userId: partyMembers.userId })
		.from(partyMembers)
		.where(
			and(
				eq(partyMembers.partyId, partyId),
				inArray(partyMembers.userId, [a, b]),
				eq(partyMembers.status, 'approved')
			)
		)
		.all()
	if (members.length !== 2) return { ok: false, error: 'member_not_found' }

	const [userA, userB] = a < b ? [a, b] : [b, a] // stored smaller id first, so it works both ways
	try {
		const inserted = await db
			.insert(exclusions)
			.values({ partyId, userA, userB, createdAt: now() })
			.onConflictDoNothing()
			.returning({ partyId: exclusions.partyId })
		return { ok: true, value: { added: inserted.length > 0 } }
	} catch (err) {
		// Locked since the check above: the trigger only allows new pairs while the party is open.
		if (hasDbErrorCode(err, 'party_not_open')) return { ok: false, error: 'party_not_open' }
		throw err
	}
}
