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
// Admins and organisers create parties. The creator becomes the first owner in the same batch,
// so a party never exists without an owner.
import { canCreateParties, newPartyId, type Actor, type PartyId, type Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMembers } from '../../infrastructure/data/schema'
import type { PartyDetails } from './party-details'

export type CreatePartyDeps = { db: Db; now?: () => Date }

export async function createParty(
	{ db, now = () => new Date() }: CreatePartyDeps,
	actor: Actor,
	input: PartyDetails
): Promise<Result<{ partyId: PartyId }, 'forbidden'>> {
	if (!canCreateParties(actor.role)) return { ok: false, error: 'forbidden' }

	const partyId = newPartyId()
	const at = now()
	await db.batch([
		db.insert(parties).values({ id: partyId, ...input, createdBy: actor.id, createdAt: at }),
		db.insert(partyMembers).values({
			partyId,
			userId: actor.id,
			role: 'owner',
			status: 'approved',
			source: 'creator',
			joinedAt: at,
			approvedAt: at,
			approvedBy: actor.id,
		}),
	])
	return { ok: true, value: { partyId } }
}
