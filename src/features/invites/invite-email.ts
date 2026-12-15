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
// The invite email, shared by sending and resending: the party's invite message (its hosts' own
// words, or the default) in the app's frame. The raw token only ever goes into this link.
// It comes from the party's own address (`<emailName>@<sending domain>`, named after the party) when it has one.
import { eq } from 'drizzle-orm'
import { loadPartyMessage, loadPartyValues, renderEmailMessage } from '../../application/party-message'
import { formatExpiry } from '../../domain/invite-expiry'
import type { MemberRole, PartyId, UserId } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { parties } from '../../infrastructure/data/schema'
import { emails, type Email } from '../../infrastructure/email'

export type BuildInviteEmail = (to: string, invite: { token: string; role: MemberRole; expiresAt: Date }) => Email

/**
 * Reads what every invite from `inviterId` to the party has in common, once, and returns what
 * builds each email. Null when the party or the inviter is gone.
 */
export async function prepareInviteEmails(
	db: Db,
	p: { partyId: PartyId; inviterId: UserId; baseUrl: string }
): Promise<BuildInviteEmail | null> {
	const [party, inviter, message, values] = await Promise.all([
		db
			.select({ name: parties.name, emailName: parties.emailName })
			.from(parties)
			.where(eq(parties.id, p.partyId))
			.get(),
		db.select({ name: user.name }).from(user).where(eq(user.id, p.inviterId)).get(),
		loadPartyMessage(db, p.partyId, 'invite_email'),
		loadPartyValues(db, p.partyId),
	])
	if (!party || !inviter || !values) return null

	const content = renderEmailMessage(message, { ...values, inviter_name: inviter.name })
	const from = party.emailName ? { localPart: party.emailName, name: party.name } : undefined
	return (to, invite) =>
		emails.partyInvite(to, {
			message: content,
			url: new URL(`/i/${invite.token}`, p.baseUrl).toString(),
			expires: formatExpiry(invite.expiresAt),
			coHost: invite.role === 'owner',
			from,
		})
}
