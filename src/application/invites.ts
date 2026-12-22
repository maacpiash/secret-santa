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
// The invite lifecycle, the same for party invites and organiser invites (one `invites` table,
// told apart by `kind`): issue a link, send it again, revoke it, check and record that it was
// accepted. Each address has at most one open invite per party (or one organiser invite): the
// one-open-invite index. Only a link's hash is stored, so sending again means a new link.
//
// The features keep who may do what, the emails, and what accepting grants (a party membership,
// or the organiser role), which they batch with `acceptGuard` (AGENTS.md hard rule 8).
import { and, eq, exists, gt, inArray, isNull } from 'drizzle-orm'
import { inviteExpiresAt, isExpired } from '../domain/invite-expiry'
import { newInviteId, type InviteId, type MemberRole, type PartyId, type UserId } from '../domain/types'
import { user } from '../infrastructure/data/auth-schema'
import type { Db } from '../infrastructure/data/client'
import { invites, parties } from '../infrastructure/data/schema'
import type { Mailer } from '../infrastructure/email'
import { randomToken, sha256Hex } from '../infrastructure/security/tokens'

export type InviteDeps = { db: Db; mailer: Mailer; baseUrl: string; now?: () => Date; newToken?: () => string }

/** Which invites an operation may touch: one party's, or the organiser invites. */
export type InviteScope = { kind: 'party'; partyId: PartyId } | { kind: 'organiser' }

const inScope = (scope: InviteScope) =>
	scope.kind === 'party' ? eq(invites.partyId, scope.partyId) : eq(invites.kind, 'organiser')

/** Open: not accepted or revoked, expired or not. It holds its address's one-open-invite slot. */
export const openInvite = and(isNull(invites.acceptedAt), isNull(invites.revokedAt))

/** Live: open and not expired at `at`, so the link still works. */
const liveAt = (at: Date) => and(openInvite, gt(invites.expiresAt, at))

export type IssuedInvite = { id: InviteId; email: string; token: string; expiresAt: Date }

/**
 * New links for `emails` (normalised, de-duplicated), unless one is already out and unexpired.
 * An expired open invite is renewed in place, since it still holds the slot.
 */
export async function issueInvites(
	db: Db,
	target: { kind: 'party'; partyId: PartyId; role: MemberRole } | { kind: 'organiser' },
	{
		emails,
		invitedBy,
		at,
		newToken = randomToken,
	}: { emails: string[]; invitedBy: UserId; at: Date; newToken?: () => string }
): Promise<{ issued: IssuedInvite[]; alreadyInvited: string[] }> {
	if (emails.length === 0) return { issued: [], alreadyInvited: [] }

	const open = await db
		.select({ id: invites.id, email: invites.email, expiresAt: invites.expiresAt })
		.from(invites)
		.where(and(inScope(target), inArray(invites.email, emails), openInvite))
		.all()
	const openByEmail = new Map(open.map(i => [i.email, i]))
	// Already out and unexpired: sending it again is reissueInvite.
	const isOut = (email: string) => {
		const existing = openByEmail.get(email)
		return existing !== undefined && !isExpired(existing.expiresAt, at)
	}
	const fresh = await Promise.all(
		emails
			.filter(email => !isOut(email))
			.map(async email => {
				const token = newToken()
				return { email, token, tokenHash: await sha256Hex(token) }
			})
	)
	if (fresh.length === 0) return { issued: [], alreadyInvited: emails }

	const role = target.kind === 'party' ? { role: target.role } : {}
	const expiresAt = inviteExpiresAt(at)
	const statements = fresh.map(({ email, tokenHash }) => {
		const existing = openByEmail.get(email)
		return existing
			? db
					.update(invites)
					.set({ tokenHash, ...role, invitedBy, createdAt: at, expiresAt })
					.where(and(eq(invites.id, existing.id), openInvite))
					.returning({ id: invites.id })
			: // DO NOTHING on the one-open-invite index: a parallel send got there first.
				db
					.insert(invites)
					.values({
						id: newInviteId(),
						kind: target.kind,
						partyId: target.kind === 'party' ? target.partyId : null,
						...role,
						email,
						tokenHash,
						invitedBy,
						createdAt: at,
						expiresAt,
					})
					.onConflictDoNothing()
					.returning({ id: invites.id })
	})
	// One round trip. Losing a race doesn't fail the batch: that statement just returns no row.
	const [first, ...rest] = statements
	const rows = await db.batch([first, ...rest])

	const issued: IssuedInvite[] = []
	fresh.forEach(({ email, token }, i) => {
		const [row] = rows[i]
		if (row) issued.push({ id: row.id, email, token, expiresAt })
	})
	const issuedEmails = new Set(issued.map(i => i.email))
	return { issued, alreadyInvited: emails.filter(email => !issuedEmails.has(email)) }
}

/** A reissued invite; a party invite's comes with its role. */
type Reissued = { email: string; token: string; expiresAt: Date }
export type ReissuedInvite<S extends InviteScope> = S extends { kind: 'party' }
	? Reissued & { role: MemberRole }
	: Reissued

/**
 * A fresh link and expiry for an open invite; replacing the hash kills the old link. Null when
 * `id` isn't an open invite in `scope`.
 */
export async function reissueInvite<S extends InviteScope>(
	db: Db,
	scope: S,
	id: InviteId,
	{ invitedBy, at, newToken = randomToken }: { invitedBy: UserId; at: Date; newToken?: () => string }
): Promise<ReissuedInvite<S> | null> {
	const token = newToken()
	const expiresAt = inviteExpiresAt(at)
	const [updated] = await db
		.update(invites)
		.set({ tokenHash: await sha256Hex(token), expiresAt, invitedBy })
		.where(and(eq(invites.id, id), inScope(scope), openInvite))
		.returning({ email: invites.email, role: invites.role })
	// invites_shape_ck: a party invite always has a role.
	return updated ? ({ ...updated, token, expiresAt } as ReissuedInvite<S>) : null
}

/** Revokes an open invite: its link stops working. False when `id` isn't one in `scope`. */
export async function revokeOpenInvite(db: Db, scope: InviteScope, id: InviteId, at: Date): Promise<boolean> {
	const updated = await db
		.update(invites)
		.set({ revokedAt: at })
		.where(and(eq(invites.id, id), inScope(scope), openInvite))
		.returning({ id: invites.id })
	return updated.length > 0
}

export type AcceptRefusal = 'invalid_invite' | 'expired' | 'wrong_email'

/**
 * The checks before accepting an invite found by its link. 'already': this person accepted it
 * before (double-click, back button), which is fine; someone else's used invite isn't.
 */
export async function checkAccept(
	db: Db,
	invite: {
		email: string
		expiresAt: Date
		acceptedAt: Date | null
		acceptedBy: UserId | null
		revokedAt: Date | null
	},
	actorId: UserId,
	at: Date
): Promise<'accept' | 'already' | AcceptRefusal> {
	if (invite.revokedAt) return 'invalid_invite'
	if (invite.acceptedAt) return invite.acceptedBy === actorId ? 'already' : 'invalid_invite'
	if (isExpired(invite.expiresAt, at)) return 'expired'
	// The account's own address, from the database: an invite works only for the address it was sent to.
	const me = await db.select({ email: user.email }).from(user).where(eq(user.id, actorId)).get()
	return me?.email === invite.email ? 'accept' : 'wrong_email'
}

/**
 * The two halves of accepting, for one batch with the statement that grants what the invite is
 * for, so a revoke, resend or expiry landing at the same time wins cleanly:
 * - `stillLive`: put it in the granting statement's WHERE, so it changes nothing once the invite
 *   isn't live;
 * - `markAccepted`: records the acceptance, under the same guard; returns its id when it did.
 */
export function acceptGuard(db: Db, id: InviteId, actorId: UserId, at: Date) {
	const live = and(eq(invites.id, id), liveAt(at))
	return {
		stillLive: exists(db.select({ id: invites.id }).from(invites).where(live)),
		markAccepted: db
			.update(invites)
			.set({ acceptedAt: at, acceptedBy: actorId })
			.where(live)
			.returning({ id: invites.id }),
	}
}

/**
 * The address an invite link was sent to, while it can still be used (live; for a party invite,
 * the party is open). Null otherwise.
 */
export async function liveInviteAddress(db: Db, token: string, at: Date): Promise<string | null> {
	const invite = await db
		.select({ email: invites.email, kind: invites.kind, partyStatus: parties.status })
		.from(invites)
		.leftJoin(parties, eq(parties.id, invites.partyId))
		.where(and(eq(invites.tokenHash, await sha256Hex(token)), liveAt(at)))
		.get()
	if (!invite) return null
	return invite.kind === 'organiser' || invite.partyStatus === 'open' ? invite.email : null
}
