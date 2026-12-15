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
// Owners create (or replace) the party's share link. Only the hash is stored, so the raw token
// is returned exactly once for the page to show; replacing the hash kills the old link.
import { and, eq } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, PartyId, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties } from '../../infrastructure/data/schema'
import { randomToken, sha256Hex } from '../../infrastructure/security/tokens'

export type RotateShareLinkDeps = { db: Db; newToken?: () => string }

export async function rotateShareLink(
	{ db, newToken = randomToken }: RotateShareLinkDeps,
	actor: Actor,
	partyId: PartyId
): Promise<Result<{ token: string }, PartyAccessError | 'party_not_open'>> {
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access

	// A link to a locked party would only ever say "this party is closed", so only open parties get one.
	const token = newToken()
	const updated = await db
		.update(parties)
		.set({ joinTokenHash: await sha256Hex(token) })
		.where(and(eq(parties.id, partyId), eq(parties.status, 'open')))
		.returning({ id: parties.id })
	return updated.length > 0 ? { ok: true, value: { token } } : { ok: false, error: 'party_not_open' }
}
