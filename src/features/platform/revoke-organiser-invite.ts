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
// The platform owner cancels an organiser invite that hasn't been used. Its link stops working.
import { and, eq, isNull } from 'drizzle-orm'
import { isPlatformOwner, type Actor, type InviteId, type Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { invites } from '../../infrastructure/data/schema'

export async function revokeOrganiserInvite(
	{ db, now = () => new Date() }: { db: Db; now?: () => Date },
	actor: Actor,
	inviteId: InviteId
): Promise<Result<null, 'forbidden' | 'invite_not_found'>> {
	if (!isPlatformOwner(actor.role)) return { ok: false, error: 'forbidden' }

	const updated = await db
		.update(invites)
		.set({ revokedAt: now() })
		.where(
			and(
				eq(invites.id, inviteId),
				eq(invites.kind, 'organiser'),
				isNull(invites.acceptedAt),
				isNull(invites.revokedAt)
			)
		)
		.returning({ id: invites.id })
	return updated.length > 0 ? { ok: true, value: null } : { ok: false, error: 'invite_not_found' }
}
