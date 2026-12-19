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
// The editable details of a party (name, budget, swap date, email name): validating what an owner
// typed, and turning stored values back into form values. Pure, so it's shared by create and edit.
// After the draw only the gift details (budget, swap date) can change: see update-party.ts.
import { charCount, oneLine } from '../../domain/text'
import type { IsoDate } from '../../domain/types'

export const MAX_NAME_LENGTH = 80
const MAX_BUDGET_CENTS = 100_000_00 // $100,000: catches typos, keeps us well inside integer range

export const MAX_EMAIL_NAME_LENGTH = 40

/**
 * Local parts a party can't take: mailbox names with a meaning of their own, plus whatever the
 * app's own sender uses (passed in), so a party can't pose as the login emails.
 */
export const RESERVED_EMAIL_NAMES = [
	'abuse',
	'admin',
	'administrator',
	'hostmaster',
	'mailer-daemon',
	'no-reply',
	'noreply',
	'postmaster',
	'root',
	'security',
	'support',
	'webmaster',
]

export type PartyDetails = {
	name: string
	budgetCents: number | null
	swapDate: IsoDate | null
	/** Party emails come from `<emailName>@<sending domain>`. */
	emailName: string
}

/** What hosts can still change after the draw: neither changes who's buying for whom. */
export type GiftDetails = Pick<PartyDetails, 'budgetCents' | 'swapDate'>

/** Raw form values, as typed. */
export type PartyDetailsForm = { name: string; budget: string; swapDate: string; emailName: string }
export type GiftDetailsForm = Pick<PartyDetailsForm, 'budget' | 'swapDate'>
export type PartyDetailsErrors = Partial<Record<keyof PartyDetailsForm, string>>

export type ParsedPartyDetails = { ok: true; value: PartyDetails } | { ok: false; errors: PartyDetailsErrors }
export type ParsedGiftDetails = { ok: true; value: GiftDetails } | { ok: false; errors: PartyDetailsErrors }

/** The budget and swap date alone: the edit form of a drawn party. */
export function parseGiftDetails(form: GiftDetailsForm): ParsedGiftDetails {
	const errors: PartyDetailsErrors = {}
	const budgetCents = parseBudget(form.budget)
	if (budgetCents === undefined) errors.budget = 'Enter the budget as an amount, like 50 or 49.95.'
	else if (budgetCents !== null && budgetCents > MAX_BUDGET_CENTS) errors.budget = 'That budget looks too high.'

	const swapDate = parseIsoDate(form.swapDate)
	if (swapDate === undefined) errors.swapDate = 'Enter a real date.'

	if (Object.keys(errors).length > 0) return { ok: false, errors }
	return { ok: true, value: { budgetCents: budgetCents!, swapDate: swapDate! } }
}

/** `reserved`: extra names to refuse, e.g. the local part of the app's default sender. */
export function parsePartyDetails(form: PartyDetailsForm, reserved: readonly string[] = []): ParsedPartyDetails {
	const errors: PartyDetailsErrors = {}
	const taken = reservedEmailNames(reserved)

	const name = oneLine(form.name) // shown to every guest and in email subjects
	if (!name) errors.name = 'Give the party a name.'
	else if (charCount(name) > MAX_NAME_LENGTH) errors.name = `Keep the name under ${MAX_NAME_LENGTH} characters.`

	const gift = parseGiftDetails(form)
	if (!gift.ok) Object.assign(errors, gift.errors)

	const typed = form.emailName.trim().toLowerCase()
	const emailName = emailNameFor(form, taken)
	if (typed && !isValidEmailName(typed)) {
		errors.emailName = `Use lowercase letters, numbers and hyphens, up to ${MAX_EMAIL_NAME_LENGTH} characters (like family-christmas).`
	} else if (typed && taken.has(typed)) {
		errors.emailName = 'That address is reserved. Pick another.'
	}

	if (Object.keys(errors).length > 0 || !gift.ok) return { ok: false, errors }
	return { ok: true, value: { name, ...gift.value, emailName } }
}

/** The built-in reserved names plus `extra` (e.g. the local part of the app's default sender). */
export const reservedEmailNames = (extra: readonly string[] = []): ReadonlySet<string> =>
	new Set([...RESERVED_EMAIL_NAMES, ...extra.map((r) => r.toLowerCase())])

/**
 * The email name a form would get: what was typed, lowercased, or if blank one made from the party
 * name, so most owners never think about it. (Not validated: see parsePartyDetails.)
 */
export function emailNameFor(
	form: Pick<PartyDetailsForm, 'name' | 'emailName'>,
	reserved: ReadonlySet<string>
): string {
	return form.emailName.trim().toLowerCase() || toEmailName(oneLine(form.name), reserved)
}

/**
 * Letters, digits and single hyphens; starts and ends with a letter or digit. Safe in any mail header.
 * No ReDoS: each repeat must start with a hyphen, so there's one way to match, and the length is capped first.
 */
export const isValidEmailName = (value: string) =>
	value.length <= MAX_EMAIL_NAME_LENGTH && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) // nosemgrep: detect-redos

/** "Family Christmas 2026!" → "family-christmas-2026". Never empty, never reserved. */
export function toEmailName(partyName: string, reserved: ReadonlySet<string> = new Set(RESERVED_EMAIL_NAMES)): string {
	const slug = partyName
		.normalize('NFKD')
		.replaceAll(/[\u0300-\u036f]/g, '') // "Noël" → "Noel"
		.toLowerCase()
		.replaceAll(/[^a-z0-9]+/g, '-')
		.slice(0, MAX_EMAIL_NAME_LENGTH)
		.replaceAll(/^-+|-+$/g, '')
	if (!slug) return 'party'
	return reserved.has(slug) ? `${slug.slice(0, MAX_EMAIL_NAME_LENGTH - 6)}-party` : slug
}

/** '' → null (no budget); '50', '$49.95', '1,000' → cents; anything else → undefined (invalid). */
export function parseBudget(raw: string): number | null | undefined {
	const value = raw.trim().replace(/^\$/, '').replaceAll(',', '')
	if (!value) return null
	const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(value)
	if (!match) return undefined
	// String arithmetic, not parseFloat: 0.1 + 0.2 style rounding has no place near money.
	return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
}

/** '' → null (no date); a real 'YYYY-MM-DD' calendar date → itself; anything else → undefined. */
export function parseIsoDate(raw: string): IsoDate | null | undefined {
	const value = raw.trim()
	if (!value) return null
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined
	// Round-trip through Date: '2026-02-30' becomes March 2nd and so fails the comparison.
	const date = new Date(`${value}T00:00:00Z`)
	return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? (value as IsoDate) : undefined
}

/** Stored values → what the edit form shows. (`emailName` is null for parties made before it existed.) */
export function toPartyDetailsForm(
	details: Omit<PartyDetails, 'emailName'> & { emailName: string | null }
): PartyDetailsForm {
	const c = details.budgetCents
	const budget =
		c === null ? '' : c % 100 === 0 ? String(c / 100) : `${Math.floor(c / 100)}.${String(c % 100).padStart(2, '0')}`
	return { name: details.name, budget, swapDate: details.swapDate ?? '', emailName: details.emailName ?? '' }
}
