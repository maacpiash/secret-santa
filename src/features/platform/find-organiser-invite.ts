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
// Looks up an organiser invite by its link token (hashed: the raw token is never stored).
import { and, eq } from 'drizzle-orm'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { invites } from '../../infrastructure/data/schema'
import { sha256Hex } from '../../infrastructure/security/tokens'

export async function findOrganiserInviteByToken(db: Db, token: string) {
	return db
		.select({
			id: invites.id,
			email: invites.email,
			expiresAt: invites.expiresAt,
			acceptedAt: invites.acceptedAt,
			acceptedBy: invites.acceptedBy,
			revokedAt: invites.revokedAt,
			inviterName: user.name,
		})
		.from(invites)
		.innerJoin(user, eq(user.id, invites.invitedBy))
		.where(and(eq(invites.tokenHash, await sha256Hex(token)), eq(invites.kind, 'organiser')))
		.get()
}
