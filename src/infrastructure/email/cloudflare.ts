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
		.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ')
		.replace(/ {2,}/g, ' ')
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
