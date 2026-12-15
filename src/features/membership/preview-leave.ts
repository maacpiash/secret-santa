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
// What the "Leave this party?" confirmation page needs to know.
import { and, eq, ne } from 'drizzle-orm'
import type { Actor, MemberRole, MemberStatus, PartyId, PartyStatus, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMembers } from '../../infrastructure/data/schema'

export type LeavePreview = { name: string; partyStatus: PartyStatus; role: MemberRole; status: MemberStatus }

export async function previewLeave(
	{ db }: { db: Db },
	actor: Actor,
	partyId: PartyId
): Promise<Result<LeavePreview, 'party_not_found'>> {
	const row = await db
		.select({
			name: parties.name,
			partyStatus: parties.status,
			role: partyMembers.role,
			status: partyMembers.status,
		})
		.from(partyMembers)
		.innerJoin(parties, eq(parties.id, partyMembers.partyId))
		.where(
			and(
				eq(partyMembers.partyId, partyId),
				eq(partyMembers.userId, actor.id),
				ne(partyMembers.status, 'removed')
			)
		)
		.get()
	return row ? { ok: true, value: row } : { ok: false, error: 'party_not_found' }
}
