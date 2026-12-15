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
// Owners lock a party to get it ready for the draw: nobody can join, leave or change who's in the
// draw while it's locked (the database triggers hold that). One guarded statement, so a lock and
// a join or approval racing each other can't both win. Refused while anyone is pending.
import { and, eq, notExists } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, PartyId, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMembers } from '../../infrastructure/data/schema'
import { partyStatus } from './party-status'

export type LockPartyError = PartyAccessError | 'has_pending' | 'party_drawn'

/** `changed` is false when it was already locked (e.g. a double-click): nothing to log. */
export async function lockParty(
	{ db, now = () => new Date() }: { db: Db; now?: () => Date },
	actor: Actor,
	partyId: PartyId
): Promise<Result<{ changed: boolean }, LockPartyError>> {
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access

	const pending = db
		.select({ userId: partyMembers.userId })
		.from(partyMembers)
		.where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.status, 'pending')))
	const locked = await db
		.update(parties)
		.set({ status: 'locked', lockedAt: now() })
		.where(and(eq(parties.id, partyId), eq(parties.status, 'open'), notExists(pending)))
		.returning({ id: parties.id })
	if (locked.length > 0) return { ok: true, value: { changed: true } }

	// Nothing changed: work out why, for the message. The write above was already race-safe.
	switch (await partyStatus(db, partyId)) {
		case 'locked':
			return { ok: true, value: { changed: false } }
		case 'drawn':
			return { ok: false, error: 'party_drawn' }
		case 'open':
			return { ok: false, error: 'has_pending' }
		default:
			return { ok: false, error: 'party_not_found' }
	}
}
