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
// invite: one open invite per address, a link that works only for that address for
// INVITE_TTL_DAYS, and only the link's hash stored. Accepting is accept-organiser-invite.ts.
import { eq } from 'drizzle-orm'
import { issueInvites, type InviteDeps } from '../../application/invites'
import {
	canCreateParties,
	isPlatformOwner,
	isPlatformRole,
	type Actor,
	type InviteId,
	type Result,
} from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import { organiserInviteEmail } from './organiser-invite-email'

export type InviteOrganiserOutcome =
	| { outcome: 'invited'; inviteId: InviteId }
	/** They can already create parties (an organiser, or the platform owner). */
	| { outcome: 'already_organiser' }
	/** A live invite is out: "Resend" is the way to send it again. */
	| { outcome: 'already_invited' }

export async function inviteOrganiser(
	{ db, mailer, baseUrl, now = () => new Date(), newToken }: InviteDeps,
	actor: Actor,
	/** `email` must already be normalised (normalizeEmail). */
	{ email }: { email: string }
): Promise<Result<InviteOrganiserOutcome, 'forbidden'>> {
	if (!isPlatformOwner(actor.role)) return { ok: false, error: 'forbidden' }

	const [account, me] = await Promise.all([
		db.select({ role: user.role }).from(user).where(eq(user.email, email)).get(),
		db.select({ name: user.name }).from(user).where(eq(user.id, actor.id)).get(),
	])
	if (account && isPlatformRole(account.role) && canCreateParties(account.role))
		return { ok: true, value: { outcome: 'already_organiser' } }

	const { issued } = await issueInvites(
		db,
		{ kind: 'organiser' },
		{ emails: [email], invitedBy: actor.id, at: now(), newToken }
	)
	const [invite] = issued
	if (!invite) return { ok: true, value: { outcome: 'already_invited' } }

	const { token, expiresAt } = invite
	await mailer.send(organiserInviteEmail(email, { baseUrl, token, inviterName: me!.name, expiresAt }))
	return { ok: true, value: { outcome: 'invited', inviteId: invite.id } }
}
