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
import { and, eq, inArray, ne } from 'drizzle-orm'
import { issueInvites, type InviteDeps } from '../../application/invites'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import type { Actor, MemberRole, PartyId, Result } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import { partyMembers } from '../../infrastructure/data/schema'
import { prepareInviteEmails } from './invite-email'

export type SendInvitesOutcome = { invited: string[]; alreadyMembers: string[]; alreadyInvited: string[] }

export async function sendInvites(
	{ db, mailer, baseUrl, now = () => new Date(), newToken }: InviteDeps,
	actor: Actor,
	/** `emails` must already be normalised (normalizeEmail) and de-duplicated. */
	input: { partyId: PartyId; emails: string[]; role: MemberRole }
): Promise<Result<SendInvitesOutcome, PartyAccessError | 'party_not_open'>> {
	const { partyId, emails, role } = input
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access
	if (access.value.partyStatus !== 'open') return { ok: false, error: 'party_not_open' }
	if (emails.length === 0) return { ok: true, value: { invited: [], alreadyMembers: [], alreadyInvited: [] } }

	const [inviteEmail, members] = await Promise.all([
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
	])
	if (!inviteEmail) return { ok: false, error: 'party_not_found' }
	const memberEmails = new Set(members.map(m => m.email))

	const { issued, alreadyInvited } = await issueInvites(
		db,
		{ kind: 'party', partyId, role },
		{ emails: emails.filter(e => !memberEmails.has(e)), invitedBy: actor.id, at: now(), newToken }
	)
	for (const { email, token, expiresAt } of issued) await mailer.send(inviteEmail(email, { token, role, expiresAt }))
	return {
		ok: true,
		value: {
			invited: issued.map(i => i.email),
			alreadyMembers: emails.filter(e => memberEmails.has(e)),
			alreadyInvited,
		},
	}
}
