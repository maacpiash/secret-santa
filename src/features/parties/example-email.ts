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
