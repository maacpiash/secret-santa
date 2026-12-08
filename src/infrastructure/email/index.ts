// Email sending behind a tiny interface, so the provider (Cloudflare Email Service, Resend, …)
// is one file to swap, and local dev can just log to the console.

export type Email = { to: string; subject: string; text: string; html?: string }

export interface Mailer {
  send(email: Email): Promise<void>
}

/** Local dev: prints emails (including codes and links) to the `wrangler dev` console. */
export const consoleMailer: Mailer = {
  async send(email) {
    console.log(`\n✉️  To: ${email.to}\n   Subject: ${email.subject}\n\n${email.text}\n`)
  },
}

export const emails = {
  // Code only, no link: a stranger who gets it through a typo has nothing to click.
  code: (to: string, otp: string): Email => ({
    to,
    subject: `${otp} is your Secret Santa code`,
    text: `Your Secret Santa code is ${otp}\n\nIt expires in 5 minutes. If you didn't ask for it, you can ignore this email.`,
  }),

  partyInvite: (to: string, p: { inviterName: string; partyName: string; url: string; expires: string; coHost: boolean }): Email => ({
    to,
    subject: `${p.inviterName} invited you to ${p.partyName} on Secret Santa`,
    text:
      `${p.inviterName} has invited you to join "${p.partyName}"${p.coHost ? ' as a co-host' : ''} on Secret Santa.\n\n` +
      `Open this link to accept:\n\n${p.url}\n\n` +
      `The link is just for ${to} and works until ${p.expires}. If you weren't expecting it, you can ignore this email.`,
  }),

  magicLink: (to: string, url: string): Email => ({
    to,
    subject: 'Your Secret Santa login link',
    text: `Open this link to log in to Secret Santa:\n\n${url}\n\nIt expires in 15 minutes and works once. If you didn't ask for it, you can ignore this email.`,
  }),
}
