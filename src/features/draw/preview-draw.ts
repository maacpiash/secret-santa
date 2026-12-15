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
// What the draw confirmation page shows: the party's name and how many people are in the draw.
import { and, count, eq } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, PartyId, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMembers } from '../../infrastructure/data/schema'

export type DrawPreview = { partyId: PartyId; name: string; participants: number }

export async function previewDraw(
	{ db }: { db: Db },
	actor: Actor,
	partyId: PartyId
): Promise<Result<DrawPreview, PartyAccessError | 'party_not_locked' | 'already_drawn'>> {
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access
	if (access.value.partyStatus === 'drawn') return { ok: false, error: 'already_drawn' }
	if (access.value.partyStatus !== 'locked') return { ok: false, error: 'party_not_locked' }

	const [party, inDraw] = await Promise.all([
		db.select({ name: parties.name }).from(parties).where(eq(parties.id, partyId)).get(),
		db
			.select({ n: count() })
			.from(partyMembers)
			.where(
				and(
					eq(partyMembers.partyId, partyId),
					eq(partyMembers.status, 'approved'),
					eq(partyMembers.participates, true)
				)
			)
			.get(),
	])
	if (!party) return { ok: false, error: 'party_not_found' }
	return { ok: true, value: { partyId, name: party.name, participants: inDraw?.n ?? 0 } }
}
