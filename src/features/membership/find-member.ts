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
// Shared by the owner actions: after a guarded update changes nothing, works out why,
// so the route can say something useful. Reading after the fact is fine here: the write
// itself was already race-safe; this only picks the message.
import { and, eq } from 'drizzle-orm'
import type { MemberRole, MemberStatus, PartyId, PartyStatus, UserId } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMembers } from '../../infrastructure/data/schema'

export type MemberState = { role: MemberRole; status: MemberStatus; partyStatus: PartyStatus }

/** The target member and their party's status; undefined if they were never in it. */
export function findMember(db: Db, partyId: PartyId, userId: UserId): Promise<MemberState | undefined> {
	return db
		.select({ role: partyMembers.role, status: partyMembers.status, partyStatus: parties.status })
		.from(partyMembers)
		.innerJoin(parties, eq(parties.id, partyMembers.partyId))
		.where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, userId)))
		.get()
}

/** Matches only while the party is open: for guarded updates of who's in the draw. */
export const partyIsOpen = (db: Db, partyId: PartyId) =>
	db
		.select({ id: parties.id })
		.from(parties)
		.where(and(eq(parties.id, partyId), eq(parties.status, 'open')))
