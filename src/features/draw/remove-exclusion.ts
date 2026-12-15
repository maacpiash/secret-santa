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
// Hosts take a pair off the exclusions, while the party is open (guarded here rather than by a
// trigger: a DELETE trigger would also block the cascades from deleting a party or an account).
import { and, eq, exists } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { exclusions, parties } from '../../infrastructure/data/schema'
import type { ExclusionInput } from './add-exclusion'

/** `removed` is false when there was no such pair (e.g. a double-click). */
export async function removeExclusion(
	{ db }: { db: Db },
	actor: Actor,
	{ partyId, a, b }: ExclusionInput
): Promise<Result<{ removed: boolean }, PartyAccessError | 'party_not_open'>> {
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access

	const [userA, userB] = a < b ? [a, b] : [b, a]
	const open = db
		.select({ id: parties.id })
		.from(parties)
		.where(and(eq(parties.id, partyId), eq(parties.status, 'open')))
	const removed = await db
		.delete(exclusions)
		.where(
			and(eq(exclusions.partyId, partyId), eq(exclusions.userA, userA), eq(exclusions.userB, userB), exists(open))
		)
		.returning({ partyId: exclusions.partyId })
	if (removed.length > 0) return { ok: true, value: { removed: true } }
	return access.value.partyStatus === 'open'
		? { ok: true, value: { removed: false } }
		: { ok: false, error: 'party_not_open' }
}
