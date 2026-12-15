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
// A party's message (domain/party-messages.ts), ready to send or show: the hosts' own wording if
// they wrote one, otherwise the default, with its placeholders filled in. Shared by the features
// that send or show messages (invites, draw) and the one where hosts write them (parties).
import { and, asc, eq } from 'drizzle-orm'
import {
	DEFAULT_MESSAGES,
	fillPlaceholders,
	partyPlaceholderValues,
	valuesFor,
	type PlaceholderValues,
} from '../domain/party-messages'
import type { PartyId, PartyMessageKind } from '../domain/types'
import { renderMessageHtml, renderMessageText } from '../infrastructure/content/render'
import { isBlank, parseMessageHtml, type MessageNode } from '../infrastructure/content/sanitise'
import { user } from '../infrastructure/data/auth-schema'
import type { Db } from '../infrastructure/data/client'
import { parties, partyMembers, partyMessages } from '../infrastructure/data/schema'
import type { PartyEmailContent } from '../infrastructure/email'

/** A message before its placeholders are filled in. `body` is cleaned (parseMessageHtml). */
export type PartyMessage = {
	kind: PartyMessageKind
	/** Emails only. */
	subject: string | null
	/** Emails only. */
	buttonLabel: string | null
	body: MessageNode[]
	/** False: the default wording. */
	custom: boolean
}

/** A message as a host wrote it in the editor, checked (features/parties/message-form.ts), not yet saved. */
export type MessageDraft = Omit<PartyMessage, 'custom'>

/** The party's own message of this kind, or the default. */
export async function loadPartyMessage(db: Db, partyId: PartyId, kind: PartyMessageKind): Promise<PartyMessage> {
	const row = await db
		.select({
			subject: partyMessages.subject,
			buttonLabel: partyMessages.buttonLabel,
			bodyHtml: partyMessages.bodyHtml,
		})
		.from(partyMessages)
		.where(and(eq(partyMessages.partyId, partyId), eq(partyMessages.kind, kind)))
		.get()
	const source = row ?? DEFAULT_MESSAGES[kind]
	// Stored bodies were cleaned when saved. Parsing them again cleans them again, and gives the tree to fill in.
	return {
		kind,
		subject: source.subject,
		buttonLabel: source.buttonLabel,
		body: await parseMessageHtml(source.bodyHtml),
		custom: row !== undefined,
	}
}

/** The placeholders every kind can use (party name, hosts, budget, swap date). Null: no such party. */
export async function loadPartyValues(db: Db, partyId: PartyId): Promise<PlaceholderValues | null> {
	const [party, hosts] = await Promise.all([
		db
			.select({
				name: parties.name,
				budgetCents: parties.budgetCents,
				currency: parties.currency,
				swapDate: parties.swapDate,
			})
			.from(parties)
			.where(eq(parties.id, partyId))
			.get(),
		db
			.select({ name: user.name })
			.from(partyMembers)
			.innerJoin(user, eq(user.id, partyMembers.userId))
			.where(
				and(
					eq(partyMembers.partyId, partyId),
					eq(partyMembers.role, 'owner'),
					eq(partyMembers.status, 'approved')
				)
			)
			.orderBy(asc(partyMembers.joinedAt))
			.all(),
	])
	if (!party) return null
	return partyPlaceholderValues({ ...party, hostNames: hosts.map((h) => h.name) })
}

/**
 * An email message, filled in, for the frame in infrastructure/email to wrap. Only with the values
 * its kind can use (valuesFor): `values` can hold more.
 */
export function renderEmailMessage(message: MessageDraft, allValues: PlaceholderValues): PartyEmailContent {
	const values = valuesFor(message.kind, allValues)
	return {
		subject: fillPlaceholders(message.subject ?? '', values),
		buttonLabel: fillPlaceholders(message.buttonLabel ?? '', values),
		html: renderMessageHtml(message.body, values, 'email'),
		text: renderMessageText(message.body, values),
	}
}

/** A message for a page, filled in: HTML that's safe to put in it as it is. Null when there's nothing to show. */
export function renderPageMessage(message: MessageDraft, values: PlaceholderValues): string | null {
	return isBlank(message.body) ? null : renderMessageHtml(message.body, valuesFor(message.kind, values), 'page')
}
