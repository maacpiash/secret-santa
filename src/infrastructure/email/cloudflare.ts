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
// Sends through Cloudflare Email Sending's `send_email` binding (no API key: the binding is the credential).
import type { Mailer } from '.'

export type Sender = { email: string; name: string }

/**
 * A header value on one line: control characters (CR, LF, tab, NUL, ...) and Unicode line and
 * paragraph separators become a space, so a user-typed name can't start a header of its own
 * (`Bcc:`, a second `Subject:`) or break the message. Subjects and sender names hold party and
 * host names, which users type.
 */
export const headerValue = (value: string) =>
	value
		.replaceAll(/[\p{Cc}\u2028\u2029]+/gu, ' ')
		.replaceAll(/ {2,}/g, ' ')
		.trim()

/** `domain`: where per-email senders live (`<localPart>@domain`); onboarded, so any local part can send. */
export function cloudflareMailer(binding: SendEmail, defaultSender: Sender, domain: string): Mailer {
	return {
		async send(email) {
			const sender = email.from
				? { email: `${email.from.localPart}@${domain}`, name: email.from.name }
				: defaultSender
			const from = { email: sender.email, name: headerValue(sender.name) }
			try {
				await binding.send({
					from,
					to: email.to,
					subject: headerValue(email.subject),
					text: email.text,
					html: email.html,
				})
			} catch (err) {
				// Email Service errors carry a code (E_RECIPIENT_SUPPRESSED, E_RATE_LIMIT_EXCEEDED, …): keep it in the logs.
				const code = err instanceof Error && 'code' in err ? String(err.code) : undefined
				throw new Error(
					`Email Sending failed${code ? ` (${code})` : ''}: ${err instanceof Error ? err.message : String(err)}`,
					{
						cause: err,
					}
				)
			}
		},
	}
}
