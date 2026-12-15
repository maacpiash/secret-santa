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
// The party message editor's form: a subject and a button label (emails only), and the body,
// either HTML from the Trix editor or, without JavaScript, plain text. Cleaned and checked here,
// so the use cases only ever see a message that's safe to show other people.
import type { MessageDraft } from '../../application/party-message'
import {
	canUsePlaceholder,
	isEmailKind,
	isPlaceholderName,
	MESSAGE_LIMITS,
	PLACEHOLDERS,
	placeholderNamesIn,
} from '../../domain/party-messages'
import { charCount, oneLine } from '../../domain/text'
import type { PartyMessageKind } from '../../domain/types'
import {
	isBlank,
	parseMessageHtml,
	placeholderNames,
	textLength,
	textToMessageHtml,
	toStoredHtml,
	type MessageNode,
} from '../../infrastructure/content/sanitise'

/** As sent. `bodyHtml` is null without JavaScript: the editor script names that field, the page doesn't. */
export type MessageFormInput = { subject: string; buttonLabel: string; bodyHtml: string | null; bodyText: string }

/** What the form shows again after an error: what was typed, the body cleaned. */
export type MessageFormValues = { subject: string; buttonLabel: string; body: MessageNode[] }
export type MessageFormErrors = Partial<Record<'subject' | 'buttonLabel' | 'body', string>>

export type ParsedMessageForm =
	{ ok: true; draft: MessageDraft } | { ok: false; errors: MessageFormErrors; values: MessageFormValues }

const fmt = (n: number) => n.toLocaleString('en-AU')

/** What's wrong with the placeholders in a field, or null. */
function placeholderError(kind: PartyMessageKind, names: string[]): string | null {
	const unknown = names.filter((name) => !isPlaceholderName(name))
	if (unknown.length > 0) {
		return `${unknown.map((name) => `{{${name}}}`).join(', ')} ${unknown.length === 1 ? "isn't a placeholder" : "aren't placeholders"}. Use the ones listed here.`
	}
	const notHere = names.filter((name) => !canUsePlaceholder(kind, name))
	if (notHere.length > 0) {
		return `${notHere.map((name) => PLACEHOLDERS[name as keyof typeof PLACEHOLDERS].label).join(', ')} can't go in this message.`
	}
	return null
}

/** A one-line field (the subject, the button label): required, within `max` characters, known placeholders only. */
function lineError(kind: PartyMessageKind, value: string, max: number, what: string): string | null {
	if (!value) return `Write ${what}.`
	if (charCount(value) > max) return `Keep it to ${max} characters (it's ${charCount(value)}).`
	return placeholderError(kind, placeholderNamesIn(value))
}

export async function parseMessageForm(kind: PartyMessageKind, input: MessageFormInput): Promise<ParsedMessageForm> {
	const email = isEmailKind(kind)
	// Line breaks would be a way to add email headers; oneLine drops them, and any bidi tricks.
	const subject = email ? oneLine(input.subject) : ''
	const buttonLabel = email ? oneLine(input.buttonLabel) : ''
	const body = await parseMessageHtml(input.bodyHtml ?? textToMessageHtml(input.bodyText))

	const errors: MessageFormErrors = {}
	if (email) {
		const s = lineError(kind, subject, MESSAGE_LIMITS.subject, 'a subject')
		if (s) errors.subject = s
		const b = lineError(kind, buttonLabel, MESSAGE_LIMITS.buttonLabel, "the button's words")
		if (b) errors.buttonLabel = b
	}

	const length = textLength(body)
	const bodyError =
		email && isBlank(body)
			? 'Write a message, or go back to the default one.'
			: length > MESSAGE_LIMITS.bodyText
				? `Keep the message to ${fmt(MESSAGE_LIMITS.bodyText)} characters (it's ${fmt(length)}).`
				: toStoredHtml(body).length > MESSAGE_LIMITS.bodyHtml
					? 'That message has too much formatting to save. Take some out, or make it shorter.'
					: placeholderError(kind, placeholderNames(body))
	if (bodyError) errors.body = bodyError

	if (Object.keys(errors).length > 0) return { ok: false, errors, values: { subject, buttonLabel, body } }
	return { ok: true, draft: { kind, subject: email ? subject : null, buttonLabel: email ? buttonLabel : null, body } }
}
