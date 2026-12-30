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
// Header values sent to Cloudflare Email Sending: user-typed names must stay on one line.
import { describe, expect, it } from 'vitest'
import { cloudflareMailer, headerValue } from './cloudflare'

describe('headerValue', () => {
	it.each([
		['CR LF', 'Ann\r\nBcc: everyone@example.test', 'Ann Bcc: everyone@example.test'],
		['a bare LF', 'Office\nparty', 'Office party'],
		['a bare CR', 'Office\rparty', 'Office party'],
		['tabs and NUL', 'Office\t\0party', 'Office party'],
		['Unicode line and paragraph separators', 'Office\u2028party\u2029!', 'Office party !'],
		['NEL', 'Office\u0085party', 'Office party'],
	])('puts %s on one line', (_, value, expected) => {
		expect(headerValue(value)).toBe(expected)
	})

	it('leaves ordinary names alone', () => {
		expect(headerValue('Zoë’s "Office" Party 🎅')).toBe('Zoë’s "Office" Party 🎅')
	})
})

describe('cloudflareMailer', () => {
	it('sends the subject and sender name on one line', async () => {
		const sent: { subject?: string; from?: { name: string } }[] = []
		const binding = {
			send: async (m: (typeof sent)[number]) => (sent.push(m), { messageId: 'm1' }),
		} as unknown as SendEmail
		const mailer = cloudflareMailer(
			binding,
			{ email: 'noreply@santa.example.test', name: 'Secret Santa' },
			'santa.example.test'
		)

		await mailer.send({
			kind: 'invite',
			to: 'ann@example.test',
			subject: 'Bob\r\nBcc: everyone@example.test invited you',
			text: 'Hello',
			from: { localPart: 'office', name: 'Office\r\nReply-To: evil@example.test' },
		})
		expect(sent[0].subject).toBe('Bob Bcc: everyone@example.test invited you')
		expect(sent[0].from?.name).toBe('Office Reply-To: evil@example.test')
	})

	it.each([
		[
			'an error code',
			Object.assign(new Error('suppressed'), { code: 'E_RECIPIENT_SUPPRESSED' }),
			'Email Sending failed (E_RECIPIENT_SUPPRESSED): suppressed',
		],
		['no code', new Error('timed out'), 'Email Sending failed: timed out'],
		['something that isn’t an Error', 'down', 'Email Sending failed: down'],
	])('says why sending failed, with %s', async (_, thrown, message) => {
		// eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a binding may reject with anything
		const binding = { send: async () => Promise.reject(thrown) } as unknown as SendEmail
		const mailer = cloudflareMailer(
			binding,
			{ email: 'noreply@santa.example.test', name: 'Secret Santa' },
			'santa.example.test'
		)
		await expect(
			mailer.send({ kind: 'invite', to: 'ann@example.test', subject: 'Hi', text: 'Hello' })
		).rejects.toThrow(message)
	})
})
