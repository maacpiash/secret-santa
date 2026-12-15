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
// Looks up a party invite by its link token (hashed: the raw token is never stored).
import { eq } from 'drizzle-orm'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { invites, parties } from '../../infrastructure/data/schema'
import { sha256Hex } from '../../infrastructure/security/tokens'

export type FoundInvite = NonNullable<Awaited<ReturnType<typeof findInviteByToken>>>

export async function findInviteByToken(db: Db, token: string) {
	const row = await db
		.select({
			id: invites.id,
			kind: invites.kind,
			partyId: invites.partyId,
			role: invites.role,
			email: invites.email,
			invitedBy: invites.invitedBy,
			expiresAt: invites.expiresAt,
			acceptedAt: invites.acceptedAt,
			acceptedBy: invites.acceptedBy,
			revokedAt: invites.revokedAt,
			partyName: parties.name,
			partyStatus: parties.status,
			inviterName: user.name,
		})
		.from(invites)
		.innerJoin(parties, eq(parties.id, invites.partyId)) // inner: organiser invites (no party) aren't handled here
		.innerJoin(user, eq(user.id, invites.invitedBy))
		.where(eq(invites.tokenHash, await sha256Hex(token)))
		.get()
	// The CHECK guarantees party invites have both; narrowing for TypeScript.
	if (!row || row.kind !== 'party' || !row.partyId || !row.role) return undefined
	return { ...row, partyId: row.partyId, role: row.role }
}
