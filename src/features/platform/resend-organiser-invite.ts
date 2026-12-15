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
// The platform owner sends an organiser invite again, with a fresh link and expiry. Only the old
// link's hash is kept, so the same link can't be sent again; replacing the hash also kills it.
import { and, eq, isNull } from 'drizzle-orm'
import { inviteExpiresAt } from '../../domain/invite-expiry'
import { isPlatformOwner, type Actor, type InviteId, type Result } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import { invites } from '../../infrastructure/data/schema'
import { randomToken, sha256Hex } from '../../infrastructure/security/tokens'
import type { OrganiserInviteDeps } from './invite-organiser'
import { organiserInviteEmail } from './organiser-invite-email'

export async function resendOrganiserInvite(
	{ db, mailer, baseUrl, now = () => new Date(), newToken = randomToken }: OrganiserInviteDeps,
	actor: Actor,
	inviteId: InviteId
): Promise<Result<null, 'forbidden' | 'invite_not_found'>> {
	if (!isPlatformOwner(actor.role)) return { ok: false, error: 'forbidden' }

	const token = newToken()
	const expiresAt = inviteExpiresAt(now())
	const [updated] = await db
		.update(invites)
		.set({ tokenHash: await sha256Hex(token), expiresAt, invitedBy: actor.id })
		.where(
			and(
				eq(invites.id, inviteId),
				eq(invites.kind, 'organiser'),
				isNull(invites.acceptedAt),
				isNull(invites.revokedAt)
			)
		)
		.returning({ email: invites.email })
	if (!updated) return { ok: false, error: 'invite_not_found' }

	const me = await db.select({ name: user.name }).from(user).where(eq(user.id, actor.id)).get()
	await mailer.send(organiserInviteEmail(updated.email, { baseUrl, token, inviterName: me!.name, expiresAt }))
	return { ok: true, value: null }
}
