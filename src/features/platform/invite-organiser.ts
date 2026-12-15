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
// The platform owner invites someone to be an organiser, who can create parties. Like a party
// invite: one live invite per address, a link that works only for that address for
// INVITE_TTL_DAYS, and only the link's hash stored. Accepting is accept-organiser-invite.ts.
import { and, eq, isNull } from 'drizzle-orm'
import { inviteExpiresAt, isExpired } from '../../domain/invite-expiry'
import {
	canCreateParties,
	isPlatformOwner,
	isPlatformRole,
	newInviteId,
	type Actor,
	type InviteId,
	type Result,
} from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { invites } from '../../infrastructure/data/schema'
import type { Mailer } from '../../infrastructure/email'
import { randomToken, sha256Hex } from '../../infrastructure/security/tokens'
import { organiserInviteEmail } from './organiser-invite-email'

export type OrganiserInviteDeps = { db: Db; mailer: Mailer; baseUrl: string; now?: () => Date; newToken?: () => string }

export type InviteOrganiserOutcome =
	| { outcome: 'invited'; inviteId: InviteId }
	/** They can already create parties (an organiser, or the platform owner). */
	| { outcome: 'already_organiser' }
	/** A live invite is out: "Resend" is the way to send it again. */
	| { outcome: 'already_invited' }

export async function inviteOrganiser(
	{ db, mailer, baseUrl, now = () => new Date(), newToken = randomToken }: OrganiserInviteDeps,
	actor: Actor,
	/** `email` must already be normalised (normalizeEmail). */
	{ email }: { email: string }
): Promise<Result<InviteOrganiserOutcome, 'forbidden'>> {
	if (!isPlatformOwner(actor.role)) return { ok: false, error: 'forbidden' }

	const [account, live, me] = await Promise.all([
		db.select({ role: user.role }).from(user).where(eq(user.email, email)).get(),
		db
			.select({ id: invites.id, expiresAt: invites.expiresAt })
			.from(invites)
			.where(
				and(
					eq(invites.kind, 'organiser'),
					eq(invites.email, email),
					isNull(invites.acceptedAt),
					isNull(invites.revokedAt)
				)
			)
			.get(),
		db.select({ name: user.name }).from(user).where(eq(user.id, actor.id)).get(),
	])
	if (account && isPlatformRole(account.role) && canCreateParties(account.role))
		return { ok: true, value: { outcome: 'already_organiser' } }

	const at = now()
	if (live && !isExpired(live.expiresAt, at)) return { ok: true, value: { outcome: 'already_invited' } }

	const token = newToken()
	const tokenHash = await sha256Hex(token)
	const expiresAt = inviteExpiresAt(at)
	const issued = live
		? // Expired but never accepted or cancelled: it still holds the one-live-invite slot, so renew it.
			await db
				.update(invites)
				.set({ tokenHash, invitedBy: actor.id, createdAt: at, expiresAt })
				.where(and(eq(invites.id, live.id), isNull(invites.acceptedAt), isNull(invites.revokedAt)))
				.returning({ id: invites.id })
		: // DO NOTHING on the one-live-invite index: a parallel invite got there first.
			await db
				.insert(invites)
				.values({
					id: newInviteId(),
					kind: 'organiser',
					email,
					tokenHash,
					invitedBy: actor.id,
					createdAt: at,
					expiresAt,
				})
				.onConflictDoNothing()
				.returning({ id: invites.id })
	if (issued.length === 0) return { ok: true, value: { outcome: 'already_invited' } }

	await mailer.send(organiserInviteEmail(email, { baseUrl, token, inviterName: me!.name, expiresAt }))
	return { ok: true, value: { outcome: 'invited', inviteId: issued[0].id } }
}
