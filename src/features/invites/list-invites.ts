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
// The owners' invites page: open invites (not yet accepted or revoked), expired ones included
// (they can be resent). Owners typed these addresses, so showing them to owners is fine.
import { and, desc, eq } from 'drizzle-orm'
import { openInvite } from '../../application/invites'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, MemberRole, PartyId, Result } from '../../domain/types'
import type { Db } from '../../infrastructure/data/client'
import { invites, parties } from '../../infrastructure/data/schema'
import { isExpired } from '../../domain/invite-expiry'

export type InvitesPageData = Awaited<ReturnType<typeof load>>

export async function listInvites(
	{ db, now = () => new Date() }: { db: Db; now?: () => Date },
	actor: Actor,
	partyId: PartyId
): Promise<Result<InvitesPageData, PartyAccessError>> {
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access
	return { ok: true, value: await load(db, partyId, now()) }
}

async function load(db: Db, partyId: PartyId, at: Date) {
	const [party, rows] = await Promise.all([
		db.select({ name: parties.name, status: parties.status }).from(parties).where(eq(parties.id, partyId)).get(),
		db
			.select({ id: invites.id, email: invites.email, role: invites.role, expiresAt: invites.expiresAt })
			.from(invites)
			.where(and(eq(invites.partyId, partyId), openInvite))
			.orderBy(desc(invites.createdAt))
			.all(),
	])
	return {
		partyId,
		partyName: party!.name,
		partyStatus: party!.status,
		// invites_shape_ck: a party invite always has a role.
		invites: rows.map(i => ({ ...i, role: i.role as MemberRole, expired: isExpired(i.expiresAt, at) })),
	}
}
