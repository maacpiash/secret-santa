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
// A party email as someone would get it, for the message editor's preview and test emails:
// filled in with example values (sampleValues), sent to the host's own address, and its link going
// to the party page, since there's no real invite or draw behind it.
import type { MessageDraft } from '../../application/party-message'
import { renderEmailMessage } from '../../application/party-message'
import { formatExpiry, inviteExpiresAt } from '../../domain/invite-expiry'
import { sampleValues, type PlaceholderValues } from '../../domain/party-messages'
import type { PartyId } from '../../domain/types'
import { emails, type Email, type PartyEmailContent } from '../../infrastructure/email'

export type ExampleContext = {
	partyId: PartyId
	party: { name: string; emailName: string | null }
	host: { name: string; email: string }
	/** The party's own values (loadPartyValues). */
	values: PlaceholderValues
	baseUrl: string
	now: Date
}

/** `draft` must be an email kind. `message`: the host's part of it, filled in. */
export function exampleEmail(draft: MessageDraft, ctx: ExampleContext): { email: Email; message: PartyEmailContent } {
	const message = renderEmailMessage(draft, sampleValues(ctx.values, ctx.host.name))
	const url = new URL(`/parties/${ctx.partyId}`, ctx.baseUrl).toString()
	const from = ctx.party.emailName ? { localPart: ctx.party.emailName, name: ctx.party.name } : undefined
	const email =
		draft.kind === 'invite_email'
			? emails.partyInvite(ctx.host.email, {
					message,
					url,
					expires: formatExpiry(inviteExpiresAt(ctx.now)),
					coHost: false,
					from,
				})
			: emails.drawDone(ctx.host.email, { message, url, from })
	return { email, message }
}
