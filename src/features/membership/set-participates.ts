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
// Owners include or leave out an approved member from the draw (e.g. a host who's organising
// but not playing). Party must be open: who's in the draw is frozen once locked.
import { and, eq, exists } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { partyMembers } from '../../infrastructure/data/schema'
import type { MemberActionInput } from './approve-member'
import { findMember, partyIsOpen } from './find-member'

export async function setParticipates(
	{ db }: { db: Db },
	actor: Actor,
	{ partyId, userId, participates }: MemberActionInput & { participates: boolean }
): Promise<Result<null, PartyAccessError | 'member_not_found' | 'party_not_open' | 'not_approved'>> {
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access

	const updated = await db
		.update(partyMembers)
		.set({ participates })
		.where(
			and(
				eq(partyMembers.partyId, partyId),
				eq(partyMembers.userId, userId),
				eq(partyMembers.status, 'approved'),
				exists(partyIsOpen(db, partyId))
			)
		)
		.returning({ userId: partyMembers.userId })
	if (updated.length > 0) return { ok: true, value: null }

	const member = await findMember(db, partyId, userId)
	if (!member || member.status === 'removed') return { ok: false, error: 'member_not_found' }
	if (member.partyStatus !== 'open') return { ok: false, error: 'party_not_open' }
	return { ok: false, error: 'not_approved' }
}
