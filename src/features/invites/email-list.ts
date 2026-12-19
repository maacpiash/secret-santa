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
// Turns the owner's "one email per line" box into clean addresses. An adapter for routes.tsx:
// it uses the HTTP layer's email check, and the use case only ever sees normalised addresses.
import { normalizeEmail } from '../../infrastructure/auth/create-auth'
import { looksLikeEmail } from '../../presentation/http'

export const MAX_INVITES_PER_SEND = 50

export type EmailList = { emails: string[]; invalid: string[]; tooMany: boolean }

/** Splits on new lines, commas, semicolons and spaces; lowercases; drops duplicates and blanks. */
export function parseEmailList(raw: string): EmailList {
	const seen = new Set<string>()
	const invalid: string[] = []
	for (const part of raw.split(/[\s,;]+/)) {
		// Pasted from a mail client: "Name <a@b.com>" → a@b.com
		const value = normalizeEmail(part.replaceAll(/^<|>$/g, ''))
		if (!value) continue
		if (looksLikeEmail(value)) seen.add(value)
		else invalid.push(part.trim())
	}
	const emails = [...seen]
	return { emails, invalid, tooMany: emails.length > MAX_INVITES_PER_SEND }
}
