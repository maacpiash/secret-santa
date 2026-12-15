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
import { describe, expect, it } from 'vitest'
import { DEFAULT_MESSAGES } from '../../domain/party-messages'
import { messageTextWithTokens, renderMessageHtml, renderMessageText } from './render'
import { parseMessageHtml } from './sanitise'

const values = { party_name: 'Tom & Jerry\'s "party" <script>alert(1)</script>', guest_name: 'Ann' }
const LINK = 'rel="noopener noreferrer nofollow" target="_blank"'

describe('renderMessageHtml', () => {
	it('fills in placeholders as escaped text, and ones without a value as nothing', async () => {
		const tree = await parseMessageHtml(
			'<p>Hi {{guest_name}}, welcome to <strong>{{party_name}}</strong> on {{swap_date}}{{made_up}}.</p>'
		)
		expect(renderMessageHtml(tree, values, 'page')).toBe(
			'<p>Hi Ann, welcome to <strong>Tom &amp; Jerry&#39;s &quot;party&quot; &lt;script&gt;alert(1)&lt;/script&gt;</strong> on .</p>'
		)
	})

	it('shows a name as the characters typed, never as markup', async () => {
		const tree = await parseMessageHtml('<p>{{guest_name}}</p>')
		expect(renderMessageHtml(tree, { guest_name: '<img src=x onerror=alert(1)>' }, 'page')).toBe(
			'<p>&lt;img src=x onerror=alert(1)&gt;</p>'
		)
		expect(renderMessageHtml(tree, { guest_name: '*Sam*' }, 'email')).toBe('<p style="margin:0 0 16px;">*Sam*</p>')
		expect(renderMessageText(tree, { guest_name: '<img src=x onerror=alert(1)>' })).toBe(
			'<img src=x onerror=alert(1)>'
		)
	})

	it('never reads a value for placeholders', async () => {
		const tree = await parseMessageHtml('<p>{{guest_name}}</p>')
		expect(renderMessageHtml(tree, { guest_name: '{{recipient_name}}', recipient_name: 'Secret' }, 'page')).toBe(
			'<p>{{recipient_name}}</p>'
		)
	})

	it('opens links in a new tab, telling the site nothing', async () => {
		const tree = await parseMessageHtml('<p><a href="https://x.example/">l</a></p>')
		expect(renderMessageHtml(tree, {}, 'page')).toBe(`<p><a href="https://x.example/" ${LINK}>l</a></p>`)
		expect(renderMessageHtml(tree, {}, 'email')).toContain(
			`<a href="https://x.example/" style="color:#b3261e" ${LINK}>l</a>`
		)
	})

	it('styles emails inline, top-level blocks only', async () => {
		const tree = await parseMessageHtml(
			'<h2>T</h2><p>a <a href="https://x.example/">l</a></p><ul><li>b<ul><li>c</li></ul></li></ul>'
		)
		expect(renderMessageHtml(tree, {}, 'email')).toBe(
			'<h2 style="margin:0 0 12px;font-size:18px;line-height:1.3">T</h2>' +
				`<p style="margin:0 0 16px;">a <a href="https://x.example/" style="color:#b3261e" ${LINK}>l</a></p>` +
				'<ul style="margin:0 0 16px;padding-left:24px"><li>b<ul style="margin:0;padding-left:24px"><li>c</li></ul></li></ul>'
		)
		expect(renderMessageHtml(tree, {}, 'page')).not.toContain('style=')
	})

	it('renders the defaults through the same path', async () => {
		const tree = await parseMessageHtml(DEFAULT_MESSAGES.invite_email.bodyHtml)
		expect(renderMessageHtml(tree, { inviter_name: 'Sam', party_name: 'Office <3' }, 'page')).toBe(
			'<p>Sam has invited you to join &quot;Office &lt;3&quot; on Secret Santa.</p>'
		)
	})
})

describe('renderMessageText', () => {
	it('reads like the email, without markup', async () => {
		const tree = await parseMessageHtml(
			'<h2>Hello<br>there</h2>' +
				'<p>Hi {{guest_name}},<br><strong>welcome</strong>&nbsp;to {{party_name}}{{budget}}</p>' +
				'<p>See <a href="https://x.example/">the list</a> or <a href="https://y.example/">https://y.example/</a></p>' +
				'<ul><li>one<br>more</li><li>two<ol><li>first</li><li>second</li></ol></li></ul>' +
				'<p><br></p><p>&lt;b&gt;bye&lt;/b&gt;</p>'
		)
		expect(renderMessageText(tree, values)).toBe(
			[
				'## Hello there',
				'',
				'Hi Ann,',
				'welcome to Tom & Jerry\'s "party" <script>alert(1)</script>',
				'',
				'See the list (https://x.example/) or https://y.example/',
				'',
				'- one',
				'  more',
				'- two',
				'  1. first',
				'  2. second',
				'',
				'<b>bye</b>',
			].join('\n')
		)
	})

	it('is empty for an empty message', async () => {
		expect(renderMessageText(await parseMessageHtml(''), {})).toBe('')
	})
})

describe('messageTextWithTokens', () => {
	it('keeps placeholders as {{name}}, for the text box without JavaScript', async () => {
		const tree = await parseMessageHtml('<h2>Note</h2><p>Hi {{guest_name}}</p><ul><li>{{party_name}}</li></ul>')
		expect(messageTextWithTokens(tree)).toBe('Note\n\nHi {{guest_name}}\n\n- {{party_name}}') // no ## to save back as text
	})
})
