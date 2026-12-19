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
// Email sending behind a tiny interface: Cloudflare Email Sending in production (./cloudflare.ts),
// the console in local dev, and a capturing mailer in tests.
import { escapeHtml } from '../content/escape-html'
import { cloudflareMailer } from './cloudflare'

/**
 * `from` is optional: without it, the app's default sender (EMAIL_FROM). The domain is always ours.
 * `kind` is what logs show: never log the subject, the body or the recipient (a code's subject holds the code).
 */
export type Email = {
	kind: 'code' | 'magic-link' | 'invite' | 'organiser-invite' | 'draw' | 'recipient-changed' | 'draw-cancelled'
	to: string
	subject: string
	text: string
	html?: string
	from?: { localPart: string; name: string }
}

export interface Mailer {
	send(email: Email): Promise<void>
}

/**
 * Wraps a mailer so `send` returns at once and the email goes out after the response (waitUntil),
 * so response times don't reveal whether an email was sent. A failure is logged by kind only.
 */
export function sendAfterResponse(mailer: Mailer, ctx: Pick<ExecutionContext, 'waitUntil'>): Mailer {
	return {
		async send(email) {
			ctx.waitUntil(mailer.send(email).catch((err: unknown) => console.error('Email failed', email.kind, err)))
		},
	}
}

/** Local dev: prints emails (including codes and links) to the `wrangler dev` console. */
export const consoleMailer: Mailer = {
	async send(email) {
		const from = email.from ? `${email.from.name} <${email.from.localPart}@…>` : 'default sender'
		console.log(`\n✉️  To: ${email.to}\n   From: ${from}\n   Subject: ${email.subject}\n\n${email.text}\n`)
	},
}

/** What choosing a mailer needs from the Worker's env. CloudflareBindings satisfies this. */
export type MailerEnv = { EMAIL: SendEmail; EMAIL_TRANSPORT: string; EMAIL_FROM: string; EMAIL_FROM_NAME: string }

/**
 * Production sends through Cloudflare; local dev sets EMAIL_TRANSPORT=console (in .env) so codes
 * and links show up in the terminal. Anything but 'console' means Cloudflare, so a missing or
 * mistyped value fails towards really sending rather than silently printing.
 */
/** The domain we send from (onboarded to Email Sending): the part of EMAIL_FROM after the @. */
export const sendingDomain = (env: Pick<MailerEnv, 'EMAIL_FROM'>) =>
	env.EMAIL_FROM.slice(env.EMAIL_FROM.lastIndexOf('@') + 1)

/** The local part of the default sender, e.g. 'santa': parties can't use it. */
export const defaultLocalPart = (env: Pick<MailerEnv, 'EMAIL_FROM'>) =>
	env.EMAIL_FROM.slice(0, env.EMAIL_FROM.lastIndexOf('@'))

export function createMailer(env: MailerEnv): Mailer {
	if (env.EMAIL_TRANSPORT === 'console') return consoleMailer
	return cloudflareMailer(env.EMAIL, { email: env.EMAIL_FROM, name: env.EMAIL_FROM_NAME }, sendingDomain(env))
}

/**
 * A party's own message (application/party-message.ts), placeholders filled in, for the frame
 * below to wrap. `html` was cleaned when the hosts saved it and its values escaped since, so it
 * goes in as it is; everything else here is escaped.
 */
export type PartyEmailContent = { subject: string; buttonLabel: string; html: string; text: string }

type Block = string | { strong: string } | { link: string; label: string } | { cleanHtml: string }

/**
 * The HTML part, built from the same content as the text part. Everything is escaped: party and
 * host names are typed by users. Inline styles only (email clients ignore <style>), no images.
 */
function toHtml(blocks: Block[]): string {
	const body = blocks
		.map((b) =>
			typeof b === 'string'
				? `<p style="margin:0 0 16px">${escapeHtml(b)}</p>`
				: 'cleanHtml' in b
					? b.cleanHtml
					: 'strong' in b
						? `<p style="margin:0 0 16px;font-size:28px;font-weight:700;letter-spacing:4px">${escapeHtml(b.strong)}</p>`
						: `<p style="margin:0 0 16px"><a href="${escapeHtml(b.link)}" style="display:inline-block;padding:12px 20px;background:#b3261e;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600">${escapeHtml(b.label)}</a></p>` +
							`<p style="margin:0 0 16px;font-size:13px;color:#555555">Or paste this link into your browser: ${escapeHtml(b.link)}</p>`
		)
		.join('')
	return `<!DOCTYPE html><html><body style="margin:0;padding:24px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:16px;line-height:1.5;color:#1f1f1f"><div style="max-width:480px;margin:0 auto">${body}</div></body></html>`
}

export const emails = {
	// Code only, no link: a stranger who gets it through a typo has nothing to click.
	code: (to: string, otp: string): Email => ({
		kind: 'code',
		to,
		subject: `${otp} is your Secret Santa code`,
		text: `Your Secret Santa code is ${otp}\n\nIt expires in 5 minutes. If you didn't ask for it, you can ignore this email.`,
		html: toHtml([
			'Your Secret Santa code is',
			{ strong: otp },
			"It expires in 5 minutes. If you didn't ask for it, you can ignore this email.",
		]),
	}),

	/**
	 * The hosts' message (subject, words and button label), then what the app always says: that
	 * it's a co-host invite, the link, and who it's for and until when. `from`: the party's own
	 * sender, if it has one.
	 */
	partyInvite: (
		to: string,
		p: { message: PartyEmailContent; url: string; expires: string; coHost: boolean; from?: Email['from'] }
	): Email => {
		const coHost = p.coHost ? "You're invited as a co-host, to help run the party." : null
		const outro = `The link is just for ${to} and works until ${p.expires}. If you weren't expecting it, you can ignore this email.`
		return {
			kind: 'invite',
			to,
			from: p.from,
			subject: p.message.subject,
			text: [p.message.text, coHost, `${p.message.buttonLabel}\n${p.url}`, outro].filter(Boolean).join('\n\n'),
			html: toHtml([
				{ cleanHtml: p.message.html },
				...(coHost ? [coHost] : []),
				{ link: p.url, label: p.message.buttonLabel },
				outro,
			]),
		}
	},

	/** From the platform owner: become an organiser, who can create parties. From the app's own sender. */
	organiserInvite: (to: string, p: { inviterName: string; url: string; expires: string }): Email => {
		const intro = `${p.inviterName} has invited you to be an organiser on Secret Santa, so you can create parties and invite people to them.`
		const outro = `The link is just for ${to} and works until ${p.expires}. If you weren't expecting it, you can ignore this email.`
		return {
			kind: 'organiser-invite',
			to,
			subject: `${p.inviterName} invited you to organise parties on Secret Santa`,
			text: `${intro}\n\nOpen this link to accept:\n\n${p.url}\n\n${outro}`,
			html: toHtml([intro, { link: p.url, label: 'Become an organiser' }, outro]),
		}
	},

	/**
	 * The draw is done: the hosts' message, then the link. Only a link: the recipient's name stays
	 * behind the login, so a forwarded email, a shared inbox or a phone's notification preview gives
	 * nothing away. (The message can't name them either: see domain/party-messages.ts.)
	 */
	drawDone: (to: string, p: { message: PartyEmailContent; url: string; from?: Email['from'] }): Email => ({
		kind: 'draw',
		to,
		from: p.from,
		subject: p.message.subject,
		text: [p.message.text, `${p.message.buttonLabel}\n${p.url}`].filter(Boolean).join('\n\n'),
		html: toHtml([{ cleanHtml: p.message.html }, { link: p.url, label: p.message.buttonLabel }]),
	}),

	/** Someone left after the draw and this Santa takes over their recipient. A link only, like drawDone. */
	recipientChanged: (to: string, p: { partyName: string; url: string; from?: Email['from'] }): Email => {
		const intro = `Someone has left "${p.partyName}", so you have a new person to buy for.`
		const outro = "We don't put the name in emails, so nobody who sees this one can find out."
		return {
			kind: 'recipient-changed',
			to,
			from: p.from,
			subject: `You have a new Secret Santa recipient in ${p.partyName}`,
			text: `${intro}\n\nLog in to see who:\n\n${p.url}\n\n${outro}`,
			html: toHtml([intro, { link: p.url, label: "See who you're buying for" }, outro]),
		}
	},

	/**
	 * Someone left after the draw and it couldn't carry on: only 2 would be left, or it couldn't be
	 * fixed without starting over (exclusions; guests aren't told those exist).
	 */
	drawCancelled: (
		to: string,
		p: { partyName: string; url: string; reason: 'too_few_left' | 'no_repair'; from?: Email['from'] }
	): Email => {
		const why =
			p.reason === 'too_few_left'
				? 'only 2 people would be left in the draw: too few to keep it a secret'
				: "the draw couldn't be fixed without starting over"
		const intro = `Someone has left "${p.partyName}", and ${why}. So the draw is cancelled.`
		const outro = 'The hosts can add people and draw names again. Until then, nobody is buying for anyone.'
		return {
			kind: 'draw-cancelled',
			to,
			from: p.from,
			subject: `The draw for ${p.partyName} is cancelled`,
			text: `${intro}\n\n${outro}\n\n${p.url}`,
			html: toHtml([intro, outro, { link: p.url, label: 'Open the party' }]),
		}
	},

	magicLink: (to: string, url: string): Email => ({
		kind: 'magic-link',
		to,
		subject: 'Your Secret Santa login link',
		text: `Open this link to log in to Secret Santa:\n\n${url}\n\nIt expires in 15 minutes and works once. If you didn't ask for it, you can ignore this email.`,
		html: toHtml([
			{ link: url, label: 'Log in to Secret Santa' },
			"It expires in 15 minutes and works once. If you didn't ask for it, you can ignore this email.",
		]),
	}),
}
