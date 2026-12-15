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
// The home page: every party the user belongs to (pending included, so they can see they're
// waiting), with their role. Removed memberships are hidden.
import { desc, eq, and, ne } from 'drizzle-orm'
import type { Actor } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMembers } from '../../infrastructure/data/schema'

export type MyParty = Awaited<ReturnType<typeof listMyParties>>[number]

export async function listMyParties({ db }: { db: Db }, actor: Actor) {
	return db
		.select({
			id: parties.id,
			name: parties.name,
			status: parties.status,
			swapDate: parties.swapDate,
			role: partyMembers.role,
			memberStatus: partyMembers.status,
		})
		.from(partyMembers)
		.innerJoin(parties, eq(parties.id, partyMembers.partyId))
		.where(and(eq(partyMembers.userId, actor.id), ne(partyMembers.status, 'removed')))
		.orderBy(desc(parties.createdAt))
		.all()
}
