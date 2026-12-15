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
// Opens a party message in the editor: what's saved (or the default), or a draft the host is
// trying out, and a preview of it filled in with example values (sampleValues: the host's own
// name for the guest's, never a real pairing). For emails, also the whole email as plain text,
// built just as a test email is (example-email.ts). Hosts only.
import { and, eq } from 'drizzle-orm'
import {
	loadPartyMessage,
	loadPartyValues,
	renderPageMessage,
	type MessageDraft,
} from '../../application/party-message'
import { requirePartyRole, type PartyAccessError } from '../../application/require-party-role'
import { isEditable, isEmailKind, sampleValues } from '../../domain/party-messages'
import type { Actor, PartyId, PartyMessageKind, PartyStatus, Result } from '../../domain/types'
import type { MessageNode } from '../../infrastructure/content/sanitise'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { parties, partyMessages } from '../../infrastructure/data/schema'
import { exampleEmail } from './example-email'

/**
 * Filled in. `html` is the message alone, styled by the page rather than inline: close to the
 * email, not the same. `emailText` is the whole email, exactly, as plain text. Emails only: the
 * subject, the button and the email text.
 */
export type MessagePreview = {
	subject: string | null
	buttonLabel: string | null
	html: string | null
	emailText: string | null
}

export type MessageEditorData = {
	party: { id: PartyId; name: string; status: PartyStatus }
	kind: PartyMessageKind
	editable: boolean
	/** Whether a message of their own is saved (so there's a default to go back to). */
	custom: boolean
	updatedAt: Date | null
	updatedByName: string | null
	/** What the form shows: the draft if there is one, else what's saved. */
	message: { subject: string | null; buttonLabel: string | null; body: MessageNode[] }
	preview: MessagePreview
}

export async function previewPartyMessage(
	{ db, baseUrl, now = () => new Date() }: { db: Db; baseUrl: string; now?: () => Date },
	actor: Actor,
	input: { partyId: PartyId; kind: PartyMessageKind; draft?: MessageDraft }
): Promise<Result<MessageEditorData, PartyAccessError>> {
	const { partyId, kind } = input
	const access = await requirePartyRole(db, partyId, actor.id, 'owner')
	if (!access.ok) return access

	const [party, me, saved, row, values] = await Promise.all([
		db
			.select({ id: parties.id, name: parties.name, status: parties.status, emailName: parties.emailName })
			.from(parties)
			.where(eq(parties.id, partyId))
			.get(),
		db.select({ name: user.name, email: user.email }).from(user).where(eq(user.id, actor.id)).get(),
		loadPartyMessage(db, partyId, kind),
		db
			.select({ updatedAt: partyMessages.updatedAt, updatedByName: user.name })
			.from(partyMessages)
			.leftJoin(user, eq(user.id, partyMessages.updatedBy))
			.where(and(eq(partyMessages.partyId, partyId), eq(partyMessages.kind, kind)))
			.get(),
		loadPartyValues(db, partyId),
	])
	if (!party || !me || !values) return { ok: false, error: 'party_not_found' }

	const message = input.draft ?? saved
	const html = renderPageMessage(message, sampleValues(values, me.name))
	let preview: MessagePreview = { subject: null, buttonLabel: null, html, emailText: null }
	if (isEmailKind(kind)) {
		const { email, message: filled } = exampleEmail(message, {
			partyId,
			party,
			host: me,
			values,
			baseUrl,
			now: now(),
		})
		preview = { subject: email.subject, buttonLabel: filled.buttonLabel, html, emailText: email.text }
	}

	return {
		ok: true,
		value: {
			party: { id: party.id, name: party.name, status: party.status },
			kind,
			editable: isEditable(kind, party.status),
			custom: saved.custom,
			updatedAt: row?.updatedAt ?? null,
			updatedByName: row?.updatedByName ?? null,
			message: { subject: message.subject, buttonLabel: message.buttonLabel, body: message.body },
			preview,
		},
	}
}
