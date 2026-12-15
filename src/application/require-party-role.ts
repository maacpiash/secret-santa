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
// Authorisation for anything scoped to one party. It lives at the top level, not in a feature,
// because parties, membership, invites and the draw all need it and features can't import each other.
import { and, eq } from 'drizzle-orm'
import type { MemberRole, PartyId, PartyStatus, Result, UserId } from '../domain/types'
import type { Db } from '../infrastructure/data/client'
import { parties, partyMembers } from '../infrastructure/data/schema'

export type PartyAccess = { partyId: PartyId; partyStatus: PartyStatus; role: MemberRole }
export type PartyAccessError = 'party_not_found' | 'forbidden'

/**
 * Passes when the user is an **approved** member with at least `minRole`:
 * 'guest' lets in any approved member, 'owner' only owners (co-hosts included).
 * Non-members and removed members get 'party_not_found', so the answer doesn't reveal
 * that a party exists. Pending members get 'forbidden': they already know it does.
 */
export async function requirePartyRole(
	db: Db,
	partyId: PartyId,
	userId: UserId,
	minRole: MemberRole
): Promise<Result<PartyAccess, PartyAccessError>> {
	const row = await db
		.select({ partyStatus: parties.status, role: partyMembers.role, status: partyMembers.status })
		.from(partyMembers)
		.innerJoin(parties, eq(parties.id, partyMembers.partyId))
		.where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, userId)))
		.get()

	if (!row || row.status === 'removed') return { ok: false, error: 'party_not_found' }
	if (row.status !== 'approved' || (minRole === 'owner' && row.role !== 'owner'))
		return { ok: false, error: 'forbidden' }
	return { ok: true, value: { partyId, partyStatus: row.partyStatus, role: row.role } }
}
