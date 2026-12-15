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
// Everyone's email, read from what the console mailer prints in the server log (SERVER_LOG), as a
// developer reads codes and links in `wrangler dev`. Emails go out after the response (waitUntil),
// so every read waits for the email to turn up.
import { readFileSync } from 'node:fs'
import { expect } from '@playwright/test'
import { SERVER_LOG } from './env'

export type Email = { to: string; subject: string; text: string }

/** Every email in the log so far, oldest first. */
export function allEmails(): Email[] {
	const log = readFileSync(SERVER_LOG, 'utf8')
	return log
		.split('✉️  To: ')
		.slice(1)
		.map((block) => {
			const [head, ...rest] = block.split('\n\n')
			const to = head.split('\n')[0].trim()
			const subject = /Subject: (.*)/.exec(head)?.[1].trim() ?? ''
			// The body runs until the next line that isn't the email's: Wrangler's own, or the audit log's JSON.
			const text = rest.join('\n\n').split(/\n(?=\[wrangler|\{)/)[0]
			return { to, subject, text }
		})
}

/**
 * One test's view of the inbox. Each email is read at most once, so `latest`-style mix-ups can't
 * happen: asking for "the code for Ann" after a second login waits for the second code.
 */
export class Inbox {
	private readonly read = new Set<number>()

	constructor() {
		// Only what's sent from now on: with `--ui` (or after an earlier run against the same server),
		// the log already holds other tests' emails, codes and links that are used up.
		for (let i = 0; i < allEmails().length; i++) this.read.add(i)
	}

	/** Waits for the next unread email to `address` that `matches`, and marks it read. */
	async next(address: string, matches: (email: Email) => boolean = () => true): Promise<Email> {
		let found: Email | undefined
		await expect
			.poll(
				() => {
					const emails = allEmails()
					const at = emails.findIndex((e, i) => !this.read.has(i) && e.to === address && matches(e))
					if (at === -1) return false
					this.read.add(at)
					found = emails[at]
					return true
				},
				{ message: `an email to ${address}`, timeout: 10_000 }
			)
			.toBe(true)
		return found!
	}

	/** Waits for the next email to `address` with a link whose path matches `path`; returns its path and query. */
	async link(address: string, path: RegExp): Promise<string> {
		const email = await this.next(address, (e) => linkIn(e, path) !== undefined)
		return linkIn(email, path)!
	}

	/** Waits for the next email to `address` with a 6-digit code, and returns the code. */
	async code(address: string): Promise<string> {
		const email = await this.next(address, (e) => /\b\d{6}\b/.test(e.text))
		return /\b(\d{6})\b/.exec(email.text)![1]
	}
}

/** The path (and query) of the first link in `email` whose path matches `path`. */
export function linkIn(email: Email, path: RegExp): string | undefined {
	const url = email.text
		.match(/https?:\/\/[^\s)]+/g)
		?.map((u) => new URL(u))
		.find((u) => path.test(u.pathname))
	return url && url.pathname + url.search
}
