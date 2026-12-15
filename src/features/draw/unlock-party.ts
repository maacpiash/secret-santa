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
// Owners unlock a locked party to change who's in it. Allowed until the draw, never after.
import { and, eq } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, PartyId, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties } from '../../infrastructure/data/schema'
import { partyStatus } from './party-status'

export type UnlockPartyError = PartyAccessError | 'party_drawn'

/** `changed` is false when it was already open: nothing to log. */
export async function unlockParty(
	{ db }: { db: Db },
	actor: Actor,
	partyId: PartyId
): Promise<Result<{ changed: boolean }, UnlockPartyError>> {
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access

	// Guarded on 'locked', so an unlock racing the draw can't reopen a drawn party.
	const unlocked = await db
		.update(parties)
		.set({ status: 'open', lockedAt: null })
		.where(and(eq(parties.id, partyId), eq(parties.status, 'locked')))
		.returning({ id: parties.id })
	if (unlocked.length > 0) return { ok: true, value: { changed: true } }

	switch (await partyStatus(db, partyId)) {
		case 'open':
			return { ok: true, value: { changed: false } }
		case 'drawn':
			return { ok: false, error: 'party_drawn' }
		default:
			return { ok: false, error: 'party_not_found' }
	}
}
