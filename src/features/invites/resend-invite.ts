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
// Owners send an invite again with a fresh link and a fresh expiry. We only keep the old link's
// hash, so we can't re-send the same link; replacing the hash also kills the old one.
import { and, eq, isNull } from 'drizzle-orm'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, InviteId, PartyId, Result } from '../../domain/types'
import { invites } from '../../infrastructure/data/schema'
import { randomToken, sha256Hex } from '../../infrastructure/security/tokens'
import { prepareInviteEmails } from './invite-email'
import { inviteExpiresAt } from '../../domain/invite-expiry'
import type { InviteDeps } from './send-invites'

export async function resendInvite(
	{ db, mailer, baseUrl, now = () => new Date(), newToken = randomToken }: InviteDeps,
	actor: Actor,
	{ partyId, inviteId }: { partyId: PartyId; inviteId: InviteId }
): Promise<Result<null, PartyAccessError | 'party_not_open' | 'invite_not_found'>> {
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access
	if (access.value.partyStatus !== 'open') return { ok: false, error: 'party_not_open' }

	const token = newToken()
	const expiresAt = inviteExpiresAt(now())
	const [updated] = await db
		.update(invites)
		.set({ tokenHash: await sha256Hex(token), expiresAt, invitedBy: actor.id })
		.where(
			and(
				eq(invites.id, inviteId),
				eq(invites.partyId, partyId),
				isNull(invites.acceptedAt),
				isNull(invites.revokedAt)
			)
		)
		.returning({ email: invites.email, role: invites.role })
	if (!updated) return { ok: false, error: 'invite_not_found' }

	const inviteEmail = await prepareInviteEmails(db, { partyId, inviterId: actor.id, baseUrl })
	if (!inviteEmail) return { ok: false, error: 'party_not_found' } // deleted since: the new link goes nowhere anyway
	await mailer.send(inviteEmail(updated.email, { token, role: updated.role ?? 'guest', expiresAt }))
	return { ok: true, value: null }
}
