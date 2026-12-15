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
// After a guarded statement changes nothing, the party's status says why. Only for picking a
// message: the decision itself was made by the guarded write.
import { eq } from 'drizzle-orm'
import type { PartyId, PartyStatus } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { parties } from '../../infrastructure/data/schema'

/** The party's status now; undefined if it's gone. */
export async function partyStatus(db: Db, partyId: PartyId): Promise<PartyStatus | undefined> {
	return (await db.select({ status: parties.status }).from(parties).where(eq(parties.id, partyId)).get())?.status
}
