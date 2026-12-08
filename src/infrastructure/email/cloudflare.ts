// Sends through Cloudflare Email Sending's `send_email` binding (no API key: the binding is the credential).
import type { Mailer } from '.'

export type Sender = { email: string; name: string }

/** `domain`: where per-email senders live (`<localPart>@domain`); onboarded, so any local part can send. */
export function cloudflareMailer(binding: SendEmail, defaultSender: Sender, domain: string): Mailer {
  return {
    async send(email) {
      const from = email.from ? { email: `${email.from.localPart}@${domain}`, name: email.from.name } : defaultSender
      try {
        await binding.send({ from, to: email.to, subject: email.subject, text: email.text, html: email.html })
      } catch (err) {
        // Email Service errors carry a code (E_RECIPIENT_SUPPRESSED, E_RATE_LIMIT_EXCEEDED, …): keep it in the logs.
        const code = err instanceof Error && 'code' in err ? String(err.code) : undefined
        throw new Error(`Email Sending failed${code ? ` (${code})` : ''}: ${err instanceof Error ? err.message : String(err)}`, {
          cause: err,
        })
      }
    },
  }
}
