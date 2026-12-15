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
// Owners invite people by email. Each address gets its own link (only the hash is stored) that
// works for that address only, for INVITE_TTL_DAYS. Accepting makes them an approved member.
import { and, eq, inArray, isNull, ne } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import { newInviteId, type Actor, type MemberRole, type PartyId, type Result } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { invites, partyMembers } from '../../infrastructure/data/schema'
import type { Mailer } from '../../infrastructure/email'
import { randomToken, sha256Hex } from '../../infrastructure/security/tokens'
import { prepareInviteEmails } from './invite-email'
import { inviteExpiresAt, isExpired } from '../../domain/invite-expiry'

export type InviteDeps = { db: Db; mailer: Mailer; baseUrl: string; now?: () => Date; newToken?: () => string }

export type SendInvitesOutcome = { invited: string[]; alreadyMembers: string[]; alreadyInvited: string[] }

export async function sendInvites(
	{ db, mailer, baseUrl, now = () => new Date(), newToken = randomToken }: InviteDeps,
	actor: Actor,
	/** `emails` must already be normalised (normalizeEmail) and de-duplicated. */
	input: { partyId: PartyId; emails: string[]; role: MemberRole }
): Promise<Result<SendInvitesOutcome, PartyAccessError | 'party_not_open'>> {
	const { partyId, emails, role } = input
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access
	if (access.value.partyStatus !== 'open') return { ok: false, error: 'party_not_open' }

	const outcome: SendInvitesOutcome = { invited: [], alreadyMembers: [], alreadyInvited: [] }
	if (emails.length === 0) return { ok: true, value: outcome }

	const [inviteEmail, members, open] = await Promise.all([
		prepareInviteEmails(db, { partyId, inviterId: actor.id, baseUrl }),
		// People who left or were removed are NOT here: inviting them is how they come back.
		db
			.select({ email: user.email })
			.from(partyMembers)
			.innerJoin(user, eq(user.id, partyMembers.userId))
			.where(
				and(eq(partyMembers.partyId, partyId), ne(partyMembers.status, 'removed'), inArray(user.email, emails))
			)
			.all(),
		db
			.select({ id: invites.id, email: invites.email, expiresAt: invites.expiresAt })
			.from(invites)
			.where(
				and(
					eq(invites.partyId, partyId),
					inArray(invites.email, emails),
					isNull(invites.acceptedAt),
					isNull(invites.revokedAt)
				)
			)
			.all(),
	])
	if (!inviteEmail) return { ok: false, error: 'party_not_found' }
	const memberEmails = new Set(members.map((m) => m.email))
	const openByEmail = new Map(open.map((i) => [i.email, i]))

	const at = now()
	const expiresAt = inviteExpiresAt(at)
	for (const email of emails) {
		if (memberEmails.has(email)) {
			outcome.alreadyMembers.push(email)
			continue
		}
		const existing = openByEmail.get(email)
		if (existing && !isExpired(existing.expiresAt, at)) {
			outcome.alreadyInvited.push(email) // "Resend" is the way to send it again
			continue
		}

		const token = newToken()
		const tokenHash = await sha256Hex(token)
		let issued: unknown[]
		if (existing) {
			// Expired but never accepted or revoked: it still holds the one-live-invite slot, so renew it.
			issued = await db
				.update(invites)
				.set({ tokenHash, role, invitedBy: actor.id, createdAt: at, expiresAt })
				.where(and(eq(invites.id, existing.id), isNull(invites.acceptedAt), isNull(invites.revokedAt)))
				.returning({ id: invites.id })
		} else {
			// DO NOTHING on the one-live-invite index: a parallel send got there first.
			issued = await db
				.insert(invites)
				.values({
					id: newInviteId(),
					kind: 'party',
					partyId,
					role,
					email,
					tokenHash,
					invitedBy: actor.id,
					createdAt: at,
					expiresAt,
				})
				.onConflictDoNothing()
				.returning({ id: invites.id })
		}
		if (issued.length === 0) {
			outcome.alreadyInvited.push(email)
			continue
		}

		await mailer.send(inviteEmail(email, { token, role, expiresAt }))
		outcome.invited.push(email)
	}
	return { ok: true, value: outcome }
}
