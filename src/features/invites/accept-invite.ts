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
// The invited person accepts: they become an approved member with the invite's role.
// This is also how people who left, or were removed, come back: their old row is reactivated.
import { and, eq, exists, gt, isNull, sql } from 'drizzle-orm'
import type { Actor, InviteId, MemberRole, PartyId, Result, UserId } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { invites, parties, partyMembers } from '../../infrastructure/data/schema'
import { findInviteByToken } from './find-invite'
import { isExpired } from '../../domain/invite-expiry'

export type AcceptInviteError = 'invalid_invite' | 'expired' | 'wrong_email' | 'party_not_open'

export async function acceptInvite(
	{ db, now = () => new Date() }: { db: Db; now?: () => Date },
	actor: Actor,
	token: string
): Promise<Result<{ partyId: PartyId }, AcceptInviteError>> {
	const invite = await findInviteByToken(db, token)
	if (!invite || invite.revokedAt) return { ok: false, error: 'invalid_invite' }
	if (invite.acceptedAt) {
		// Accepting twice (double-click, back button) is fine; someone else's used invite isn't.
		return invite.acceptedBy === actor.id
			? { ok: true, value: { partyId: invite.partyId } }
			: { ok: false, error: 'invalid_invite' }
	}
	const at = now()
	if (isExpired(invite.expiresAt, at)) return { ok: false, error: 'expired' }

	// The account's own address, from the database: an invite works only for the address it was sent to.
	const me = await db.select({ email: user.email }).from(user).where(eq(user.id, actor.id)).get()
	if (me?.email !== invite.email) return { ok: false, error: 'wrong_email' }
	if (invite.partyStatus !== 'open') return { ok: false, error: 'party_not_open' }

	// One batch (a transaction). The upsert is guarded on the party being open and the invite still
	// being live at that instant, so a lock or a revoke landing at the same time wins cleanly.
	// ON CONFLICT handles everyone who already has a row (`party_members.x` = their current value):
	//   removed (left or taken out) → approved again, back in the draw, joined now
	//   pending (asked via the share link) → approved
	//   approved → unchanged, except a co-host invite promotes a guest (never demotes an owner)
	const wasApproved = sql`party_members.status = 'approved'`
	const wasRemoved = sql`party_members.status = 'removed'`
	// Fixed column names only (never user input), so sql.raw is safe here.
	const keepIfApproved = (column: string) =>
		sql.raw(`CASE WHEN party_members.status = 'approved' THEN party_members.${column} ELSE excluded.${column} END`)
	const [upserted] = await db.batch([
		db
			.insert(partyMembers)
			.select(
				db
					.select({
						partyId: sql<PartyId>`${invite.partyId}`.as('party_id'),
						userId: sql<UserId>`${actor.id}`.as('user_id'),
						role: sql<MemberRole>`${invite.role}`.as('role'),
						status: sql<'approved'>`'approved'`.as('status'),
						participates: sql<boolean>`1`.as('participates'),
						source: sql<'invite'>`'invite'`.as('source'),
						inviteId: sql<InviteId>`${invite.id}`.as('invite_id'),
						joinedAt: sql<Date>`${at.getTime()}`.as('joined_at'),
						approvedAt: sql<Date>`${at.getTime()}`.as('approved_at'),
						approvedBy: sql<UserId>`${invite.invitedBy}`.as('approved_by'),
						removedAt: sql<Date | null>`null`.as('removed_at'),
					})
					.from(parties)
					.where(
						and(
							eq(parties.id, invite.partyId),
							eq(parties.status, 'open'),
							exists(
								db
									.select({ id: invites.id })
									.from(invites)
									.where(
										and(
											eq(invites.id, invite.id),
											isNull(invites.acceptedAt),
											isNull(invites.revokedAt),
											gt(invites.expiresAt, at)
										)
									)
							)
						)
					)
			)
			.onConflictDoUpdate({
				target: [partyMembers.partyId, partyMembers.userId],
				set: {
					role: sql`CASE WHEN ${wasApproved} AND party_members.role = 'owner' THEN 'owner' ELSE excluded.role END`,
					participates: sql`CASE WHEN ${wasRemoved} THEN 1 ELSE party_members.participates END`,
					joinedAt: sql`CASE WHEN ${wasRemoved} THEN excluded.joined_at ELSE party_members.joined_at END`,
					source: keepIfApproved('source'),
					inviteId: keepIfApproved('invite_id'),
					approvedAt: keepIfApproved('approved_at'),
					approvedBy: keepIfApproved('approved_by'),
					status: 'approved',
					removedAt: null,
				},
			})
			.returning({ userId: partyMembers.userId }),
		db
			.update(invites)
			.set({ acceptedAt: at, acceptedBy: actor.id })
			.where(
				and(
					eq(invites.id, invite.id),
					isNull(invites.acceptedAt),
					isNull(invites.revokedAt),
					gt(invites.expiresAt, at)
				)
			),
	])
	if (upserted.length > 0) return { ok: true, value: { partyId: invite.partyId } }

	// Lost a race: find out to what.
	const latest = await db
		.select({ status: parties.status, acceptedBy: invites.acceptedBy })
		.from(invites)
		.innerJoin(parties, eq(parties.id, invites.partyId))
		.where(eq(invites.id, invite.id))
		.get()
	if (latest?.acceptedBy === actor.id) return { ok: true, value: { partyId: invite.partyId } }
	if (latest && latest.status !== 'open') return { ok: false, error: 'party_not_open' }
	return { ok: false, error: 'invalid_invite' }
}
