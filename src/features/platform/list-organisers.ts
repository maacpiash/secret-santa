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
// The platform owner's organisers page: everyone who's an organiser, and organiser invites not yet
// accepted or cancelled (expired ones included: they can be resent). The platform owner typed
// these addresses or invited these people, so showing their addresses to them is fine.
import { and, asc, desc, eq, isNull } from 'drizzle-orm'
import { isExpired } from '../../domain/invite-expiry'
import { isPlatformOwner, type Actor, type InviteId, type Result, type UserId } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { invites } from '../../infrastructure/data/schema'

export type OrganisersPageData = {
	organisers: { id: UserId; name: string; email: string }[]
	invites: { id: InviteId; email: string; expiresAt: Date; expired: boolean }[]
}

export async function listOrganisers(
	{ db, now = () => new Date() }: { db: Db; now?: () => Date },
	actor: Actor
): Promise<Result<OrganisersPageData, 'forbidden'>> {
	if (!isPlatformOwner(actor.role)) return { ok: false, error: 'forbidden' }

	const [organisers, pending] = await Promise.all([
		db
			.select({ id: user.id, name: user.name, email: user.email })
			.from(user)
			.where(eq(user.role, 'organiser'))
			.orderBy(asc(user.name))
			.all(),
		db
			.select({ id: invites.id, email: invites.email, expiresAt: invites.expiresAt })
			.from(invites)
			.where(and(eq(invites.kind, 'organiser'), isNull(invites.acceptedAt), isNull(invites.revokedAt)))
			.orderBy(desc(invites.createdAt))
			.all(),
	])
	const at = now()
	return {
		ok: true,
		value: {
			organisers: organisers.map((o) => ({ ...o, id: o.id as UserId })),
			invites: pending.map((i) => ({ ...i, expired: isExpired(i.expiresAt, at) })),
		},
	}
}
