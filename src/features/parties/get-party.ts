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
// The party page. Any non-removed member sees the party's details; owners also get the
// management view (who's joined, share link state). No pairings here, ever: after the draw, each
// person's recipient is on the draw feature's own page (/parties/:id/recipient).
import { and, asc, desc, eq, isNotNull, ne } from 'drizzle-orm'
import type { Actor, MemberRole, MemberStatus, PartyId, Result, UserId } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMembers } from '../../infrastructure/data/schema'

export type PartyPage = NonNullable<Awaited<ReturnType<typeof loadPartyPage>>>

export async function getParty(
	{ db }: { db: Db },
	actor: Actor,
	partyId: PartyId
): Promise<Result<PartyPage, 'party_not_found'>> {
	const page = await loadPartyPage(db, actor, partyId)
	return page ? { ok: true, value: page } : { ok: false, error: 'party_not_found' }
}

async function loadPartyPage(db: Db, actor: Actor, partyId: PartyId) {
	const row = await db
		.select({
			id: parties.id,
			name: parties.name,
			status: parties.status,
			budgetCents: parties.budgetCents,
			currency: parties.currency,
			swapDate: parties.swapDate,
			emailName: parties.emailName,
			shareLinkEnabled: isNotNull(parties.joinTokenHash),
			role: partyMembers.role,
			memberStatus: partyMembers.status,
			participates: partyMembers.participates,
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
	if (!row) return null

	const { shareLinkEnabled, role, memberStatus, participates, ...party } = row
	const viewer: { userId: UserId; role: MemberRole; status: MemberStatus; participates: boolean } = {
		userId: actor.id,
		role,
		status: memberStatus,
		participates,
	}
	const isOwner = role === 'owner' && memberStatus === 'approved'

	return {
		party,
		viewer,
		// Names only, never emails: see the privacy rules.
		management: isOwner
			? { shareLinkEnabled: Boolean(shareLinkEnabled), members: await listMembers(db, partyId) }
			: null,
	}
}

function listMembers(db: Db, partyId: PartyId) {
	return (
		db
			.select({
				userId: partyMembers.userId,
				name: user.name,
				role: partyMembers.role,
				status: partyMembers.status,
				participates: partyMembers.participates,
			})
			.from(partyMembers)
			.innerJoin(user, eq(user.id, partyMembers.userId))
			.where(and(eq(partyMembers.partyId, partyId), ne(partyMembers.status, 'removed')))
			// 'owner' > 'guest' alphabetically, so desc puts hosts first; then in the order they joined.
			.orderBy(desc(partyMembers.role), asc(partyMembers.joinedAt))
			.all()
	)
}
