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
// Party messages: hosts write the invite email, the draw email and a note on the reveal page in
// their own words. The app keeps the frame around them (the button's link, "or paste this link",
// who an invite is for and until when), so a message can't drop what keeps people safe.
//
// A message is a subject and a button label (plain text, emails only) and a body (rich text,
// stored as HTML that infrastructure/content/ has cleaned). All three can hold placeholders,
// written `{{name}}`, filled in when the message is sent or shown.
import { oneLine } from './text'
import type { IsoDate, PartyMessageKind, PartyStatus } from './types'

const ALL_KINDS = ['invite_email', 'draw_email', 'reveal_page'] as const satisfies readonly PartyMessageKind[]

/**
 * What a message can say about the party and the person reading it. `recipient_name` is only on
 * the reveal page, which only its reader sees: emails never name who someone is buying for.
 */
export const PLACEHOLDERS = {
	party_name: { label: 'Party name', kinds: ALL_KINDS },
	host_names: { label: 'Host names', kinds: ALL_KINDS },
	budget: { label: 'Budget', kinds: ALL_KINDS },
	swap_date: { label: 'Swap date', kinds: ALL_KINDS },
	inviter_name: { label: "Inviter's name", kinds: ['invite_email'] },
	guest_name: { label: "Guest's name", kinds: ['draw_email', 'reveal_page'] },
	recipient_name: { label: "Recipient's name", kinds: ['reveal_page'] },
} as const satisfies Record<string, { label: string; kinds: readonly PartyMessageKind[] }>

export type PlaceholderName = keyof typeof PLACEHOLDERS
export type PlaceholderValues = Partial<Record<PlaceholderName, string>>

export const isPlaceholderName = (name: string): name is PlaceholderName => Object.hasOwn(PLACEHOLDERS, name)

/** The placeholders `kind` can use, in the order the editor offers them. */
export const placeholdersFor = (kind: PartyMessageKind): PlaceholderName[] =>
	(Object.keys(PLACEHOLDERS) as PlaceholderName[]).filter((name) =>
		(PLACEHOLDERS[name].kinds as readonly string[]).includes(kind)
	)

export const canUsePlaceholder = (kind: PartyMessageKind, name: string) =>
	isPlaceholderName(name) && (PLACEHOLDERS[name].kinds as readonly string[]).includes(kind)

/** `{{name}}`: a placeholder as written in a subject, a button label or a stored body. */
export const PLACEHOLDER_TOKEN = /\{\{([a-z_]{1,40})\}\}/g
export const placeholderToken = (name: string) => `{{${name}}}`

/** The names in a text's `{{name}}` tokens, known or not, each once. */
export const placeholderNamesIn = (text: string): string[] => [
	...new Set(Array.from(text.matchAll(PLACEHOLDER_TOKEN), (m) => m[1])),
]

/**
 * Fills in the `{{name}}` tokens of a subject or a button label: plain text, on one line (a value
 * can't break it, and add an email header). A name without a value comes out empty.
 */
export const fillPlaceholders = (text: string, values: PlaceholderValues): string =>
	oneLine(
		text.replace(PLACEHOLDER_TOKEN, (_, name: string) => (isPlaceholderName(name) ? values[name] : undefined) ?? '')
	)

/**
 * Only the values `kind` can use. Saving checks a message's placeholders; this makes sure, however
 * a message was written, that one that isn't allowed in it comes out empty, not filled in.
 */
export const valuesFor = (kind: PartyMessageKind, values: PlaceholderValues): PlaceholderValues =>
	Object.fromEntries(Object.entries(values).filter(([name]) => canUsePlaceholder(kind, name)))

// ─── When a message can change ──────────────────────────────────────────────

/**
 * Invites only go out while the party is open, and the draw email once, at the draw. The reveal
 * page's note is read after the draw, so it can change any time.
 */
const EDITABLE_WHILE: Record<PartyMessageKind, readonly PartyStatus[]> = {
	invite_email: ['open'],
	draw_email: ['open', 'locked'],
	reveal_page: ['open', 'locked', 'drawn'],
}

export const editableStatuses = (kind: PartyMessageKind) => EDITABLE_WHILE[kind]
export const isEditable = (kind: PartyMessageKind, status: PartyStatus) => EDITABLE_WHILE[kind].includes(status)

/** Emails have a subject and a button; the reveal page has neither. */
export const isEmailKind = (kind: PartyMessageKind) => kind !== 'reveal_page'

/**
 * In characters. The body's text is what people read; its HTML (formatting included) is capped
 * separately, so formatting can't make a message huge.
 */
export const MESSAGE_LIMITS = { bodyText: 5_000, bodyHtml: 20_000, subject: 120, buttonLabel: 60 } as const

/** In URLs: /parties/:id/messages/invite. */
export const MESSAGE_SLUGS: Record<PartyMessageKind, string> = {
	invite_email: 'invite',
	draw_email: 'draw',
	reveal_page: 'reveal',
}

export const kindFromSlug = (slug: string): PartyMessageKind | null =>
	(Object.keys(MESSAGE_SLUGS) as PartyMessageKind[]).find((kind) => MESSAGE_SLUGS[kind] === slug) ?? null

// ─── Until a host writes their own ──────────────────────────────────────────

export type MessageTemplate = { subject: string | null; buttonLabel: string | null; bodyHtml: string }

export const DEFAULT_MESSAGES: Record<PartyMessageKind, MessageTemplate> = {
	invite_email: {
		subject: '{{inviter_name}} invited you to {{party_name}} on Secret Santa',
		buttonLabel: 'Accept the invite',
		bodyHtml: '<p>{{inviter_name}} has invited you to join "{{party_name}}" on Secret Santa.</p>',
	},
	// Only a link, never a name: see emails.drawDone.
	draw_email: {
		subject: 'Names are drawn for {{party_name}}',
		buttonLabel: "See who you're buying for",
		bodyHtml:
			'<p>Names have been drawn for "{{party_name}}".</p>' +
			"<p>We don't put the name in emails, so nobody who sees this one can find out. Keep it to yourself!</p>",
	},
	// Nothing: the page says who you're buying for on its own.
	reveal_page: { subject: null, buttonLabel: null, bodyHtml: '' },
}

// ─── Filling in ─────────────────────────────────────────────────────────────

export const formatBudget = (cents: number, currency: string) =>
	new Intl.NumberFormat('en-AU', {
		style: 'currency',
		currency,
		minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
	}).format(cents / 100)

/** "Sunday 20 December 2026". UTC on both sides, so a calendar date never shifts a day. */
export const formatSwapDate = (date: IsoDate) =>
	new Intl.DateTimeFormat('en-AU', {
		weekday: 'long',
		day: 'numeric',
		month: 'long',
		year: 'numeric',
		timeZone: 'UTC',
	}).format(new Date(`${date}T00:00:00Z`))

/** "Ann", "Ann and Bob", "Ann, Bob and Cat". */
export const formatNames = (names: readonly string[]) =>
	new Intl.ListFormat('en-AU', { type: 'conjunction' }).format(names)

/** The placeholders every kind can use, from the party itself. Budget and swap date are empty until set. */
export function partyPlaceholderValues(party: {
	name: string
	hostNames: readonly string[]
	budgetCents: number | null
	currency: string
	swapDate: IsoDate | null
}): PlaceholderValues {
	return {
		party_name: party.name,
		host_names: formatNames(party.hostNames),
		budget: party.budgetCents === null ? '' : formatBudget(party.budgetCents, party.currency),
		swap_date: party.swapDate ? formatSwapDate(party.swapDate) : '',
	}
}

/**
 * For previews and test emails: the host's own name stands in for the inviter's and the guest's,
 * and "Your recipient" for the recipient's. Never a real pairing, so a host can't preview their
 * way to who someone drew.
 */
export const EXAMPLE_RECIPIENT_NAME = 'Your recipient'

export const sampleValues = (party: PlaceholderValues, hostName: string): PlaceholderValues => ({
	...party,
	inviter_name: hostName,
	guest_name: hostName,
	recipient_name: EXAMPLE_RECIPIENT_NAME,
})
