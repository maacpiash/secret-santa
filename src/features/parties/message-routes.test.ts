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
// Party messages over HTTP: the editor's pages and their CSP, saving with and without JavaScript,
// previews and test emails, and the hosts' words reaching invites, the draw and the reveal page.
import { exports } from 'cloudflare:workers'
import { and, eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
	addMember,
	captureMailer,
	createDrawnPartyOf,
	createPartyOf,
	createTestParty,
	createUser,
	emailOf,
	sessionCookie,
	setPartyStatus,
	testDb,
} from '../../../tests/fixtures'
import type { Actor, PartyId, PartyMessageKind } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { messageTestSends, partyMessages } from '../../infrastructure/data/schema'
import { editorCsp, STRICT_CSP } from '../../presentation/security-headers'
import { lockParty } from '../draw/lock-party' // a test may reach across features
import { runDraw } from '../draw/run-draw'
import { sendInvites } from '../invites/send-invites'
import { HOURLY_TEST_EMAILS } from './send-test-message'

const BASE = 'http://localhost:8787'

function request(path: string, opts: { cookie?: string; form?: Record<string, string> } = {}) {
	const headers = new Headers({ origin: BASE })
	if (opts.cookie) headers.set('cookie', opts.cookie)
	let body: FormData | undefined
	if (opts.form) {
		body = new FormData() // multipart, as the editor's form sends it
		for (const [name, value] of Object.entries(opts.form)) body.set(name, value)
	}
	return exports.default.fetch(
		new Request(`${BASE}${path}`, { method: body ? 'POST' : 'GET', headers, body, redirect: 'manual' })
	)
}

/** The page's text, as someone reads it. */
const textOf = (html: string) =>
	html
		.replaceAll(/<[^>]+>/g, ' ')
		.replaceAll('&#39;', "'")
		.replaceAll('&quot;', '"')
		.replaceAll('&amp;', '&')
		.replaceAll(/\s+/g, ' ')

const stored = (db: Db, partyId: PartyId, kind: PartyMessageKind) =>
	db
		.select()
		.from(partyMessages)
		.where(and(eq(partyMessages.partyId, partyId), eq(partyMessages.kind, kind)))
		.get()

async function hostOf(db: Db, name = 'Xmas') {
	const party = await createTestParty(db, name)
	return { ...party, cookie: await sessionCookie(emailOf(party.owner)) }
}

const save = (partyId: PartyId, slug: string, cookie: string, form: Record<string, string>) =>
	request(`/parties/${partyId}/messages/${slug}`, { cookie, form: { intent: 'save', ...form } })

afterEach(() => vi.restoreAllMocks())

describe('the editor page', () => {
	const db = testDb()

	it('loads Trix and the editor script by a fresh nonce, and allows nothing else', async () => {
		const { partyId, cookie } = await hostOf(db)
		const nonces = new Set<string>()
		for (const slug of ['invite', 'draw', 'reveal', 'invite']) {
			const res = await request(`/parties/${partyId}/messages/${slug}`, { cookie })
			expect(res.status, slug).toBe(200)
			const html = await res.text()
			const nonce = /<meta name="trix-csp-nonce" content="([^"]+)"/.exec(html)?.[1]
			expect(nonce, slug).toMatch(/^[A-Za-z0-9+/]{22}==$/)
			expect(res.headers.get('content-security-policy'), slug).toBe(editorCsp(nonce!))
			expect(html.match(/<script[^>]*>/g), slug).toEqual([
				`<script src="/vendor/trix/trix.umd.min.js" nonce="${nonce}" defer=""></script>`.replace(
					'</script>',
					''
				),
				`<script src="/js/message-editor.js" nonce="${nonce}" defer=""></script>`.replace('</script>', ''),
			])
			expect(html, slug).not.toMatch(/<style|\sstyle=|\son[a-z]+=/i)
			nonces.add(nonce!)
		}
		expect(nonces.size).toBe(4)
		expect(editorCsp('n')).toBe(
			"default-src 'none'; script-src 'nonce-n'; style-src 'self' 'nonce-n'; img-src 'self'; form-action 'self' https://accounts.google.com; base-uri 'none'; frame-ancestors 'none'; connect-src 'self'"
		)
	})

	it('works without JavaScript: a plain text box, sent as multipart', async () => {
		const { partyId, cookie } = await hostOf(db)
		const html = await (await request(`/parties/${partyId}/messages/invite`, { cookie })).text()
		expect(html).toContain('enctype="multipart/form-data"')
		expect(html).toContain(
			'<textarea id="body-text" name="body_text" rows="10">{{inviter_name}} has invited you to join &quot;{{party_name}}&quot; on Secret Santa.</textarea>'
		)
		expect(html).not.toContain('name="body_html"') // only the script adds that field
		expect(html).toContain('data-editor-html="&lt;div&gt;&lt;figure data-trix-attachment=')
	})

	it('gives the editor only the formatting the server keeps, and the fields this message can use', async () => {
		const { partyId, cookie } = await hostOf(db)
		const toolbar = (html: string) =>
			html.slice(html.indexOf('<template id="message-toolbar-template">'), html.indexOf('</template>'))
		const invite = toolbar(await (await request(`/parties/${partyId}/messages/invite`, { cookie })).text())
		const attributes = Array.from(invite.matchAll(/data-trix-attribute="(\w+)"/g), m => m[1])
		expect(attributes).toEqual(['bold', 'italic', 'href', 'heading2', 'bullet', 'number'])
		expect(invite).toContain('Insert field ▾')
		const fields = (html: string) => Array.from(html.matchAll(/data-field="(\w+)"/g), m => m[1])
		expect(fields(invite)).toEqual(['party_name', 'host_names', 'budget', 'swap_date', 'inviter_name'])
		const reveal = toolbar(await (await request(`/parties/${partyId}/messages/reveal`, { cookie })).text())
		expect(fields(reveal)).toContain('recipient_name')
	})

	it('shows the message with no editor and the strict policy once it can’t change', async () => {
		const { partyId, cookie } = await hostOf(db)
		await setPartyStatus(db, partyId, 'locked')
		const res = await request(`/parties/${partyId}/messages/invite`, { cookie })
		expect(res.headers.get('content-security-policy')).toBe(STRICT_CSP)
		const html = await res.text()
		expect(html).not.toMatch(/<script|<form[^>]*multipart/)
		expect(textOf(html)).toContain('Invites only go out while the party is open.')
		expect(html).toContain('<section id="preview"') // still shows what it says
		expect(textOf(html)).toContain('Olive Owner has invited you to join "Xmas" on Secret Santa.')
		expect(html).not.toContain('<dialog id="preview-dialog"')
	})

	it('is for the party’s hosts', async () => {
		const { partyId } = await hostOf(db)
		const guest = await sessionCookie(emailOf(await addMember(db, partyId)))
		const stranger = await sessionCookie(emailOf(await createUser(db)))
		for (const path of [
			`/parties/${partyId}/messages`,
			`/parties/${partyId}/messages/draw`,
			`/parties/${partyId}/messages/draw/reset`,
		]) {
			expect((await request(path, { cookie: guest })).status, path).toBe(403)
			expect((await request(path, { cookie: stranger })).status, path).toBe(404)
		}
		expect(
			(await save(partyId, 'draw', guest, { subject: 's', button_label: 'b', body_html: '<div>x</div>' })).status
		).toBe(403)
		expect((await request(`/parties/${partyId}/messages/draw/reset`, { cookie: guest, form: {} })).status).toBe(403)
		expect(await stored(db, partyId, 'draw_email')).toBeUndefined()
		const host = (await hostOf(db)).cookie
		const nope = `/parties/${partyId}/messages/nope`
		for (const [path, form] of [
			[nope, undefined],
			[nope, { intent: 'save' }],
			[`${nope}/preview`, {}],
			[`${nope}/reset`, undefined],
			[`${nope}/reset`, {}],
		] as const)
			expect((await request(path, { cookie: host, form })).status, path).toBe(404)
		// A stranger's draft with mistakes in it gets the same answer as a good one.
		expect((await save(partyId, 'draw', stranger, { subject: '', button_label: '', body_html: '' })).status).toBe(
			404
		)
	})

	it('is linked from the party page, for hosts only, and listed with what’s custom', async () => {
		const { partyId, cookie } = await hostOf(db)
		const guest = await sessionCookie(emailOf(await addMember(db, partyId)))
		expect(await (await request(`/parties/${partyId}`, { cookie })).text()).toContain(
			`href="/parties/${partyId}/messages"`
		)
		expect(await (await request(`/parties/${partyId}`, { cookie: guest })).text()).not.toContain('/messages')
		await save(partyId, 'reveal', cookie, { body_html: '<div>Have fun</div>' })
		const list = textOf(await (await request(`/parties/${partyId}/messages`, { cookie })).text())
		expect(list).toMatch(
			/Invite email The default .*Draw email The default .*Note on the reveal page Your own words, saved .* by Olive Owner/
		)
	})
})

describe('saving', () => {
	const db = testDb()

	it('keeps the editor’s HTML, cleaned, and says so', async () => {
		const { partyId, cookie } = await hostOf(db)
		const res = await save(partyId, 'invite', cookie, {
			subject: 'Join {{party_name}}',
			button_label: 'I’m in',
			body_html:
				'<div>Hi <strong>there</strong><img src="https://tracker.example/p.gif"><script>alert(1)</script></div>',
		})
		expect(res.status).toBe(303)
		expect(res.headers.get('location')).toBe(`/parties/${partyId}/messages/invite?done=saved`)
		expect(await stored(db, partyId, 'invite_email')).toMatchObject({
			subject: 'Join {{party_name}}',
			buttonLabel: 'I’m in',
			bodyHtml: '<p>Hi <strong>there</strong></p>',
		})
		expect(textOf(await (await request(res.headers.get('location')!, { cookie })).text())).toContain(
			"Saved. It's used from now on."
		)
	})

	it('names a missing button label, and every placeholder it doesn’t know', async () => {
		const { partyId, cookie } = await hostOf(db)
		const res = await save(partyId, 'draw', cookie, {
			subject: 'Drawn',
			button_label: '',
			body_html: '<div>{{nope}} and {{nah}}</div>',
		})
		expect(res.status).toBe(400)
		const text = textOf(await res.text())
		expect(text).toContain("{{nope}}, {{nah}} aren't placeholders.")
		expect(text).toContain("Write the button's words.")
	})

	it('takes the plain text box without JavaScript', async () => {
		const { partyId, cookie } = await hostOf(db)
		await save(partyId, 'reveal', cookie, { body_text: 'Hi {{guest_name}}!\r\n\r\nSpend <= {{budget}}' })
		expect((await stored(db, partyId, 'reveal_page'))?.bodyHtml).toBe(
			'<p>Hi {{guest_name}}!</p><p>Spend &lt;= {{budget}}</p>'
		)
	})

	it('shows the form again with what was wrong, keeping what was typed', async () => {
		const { partyId, cookie } = await hostOf(db)
		const res = await save(partyId, 'draw', cookie, {
			subject: '',
			button_label: 'Go',
			body_html: '<div>For {{recipient_name}}</div>',
		})
		expect(res.status).toBe(400)
		const nonce = /<meta name="trix-csp-nonce" content="([^"]+)"/.exec(await res.clone().text())?.[1]
		expect(res.headers.get('content-security-policy')).toBe(editorCsp(nonce!))
		const html = await res.text()
		expect(textOf(html)).toContain('Write a subject.')
		expect(textOf(html)).toContain("Recipient's name can't go in this message.")
		expect(html).toContain('&amp;quot;field&amp;quot;:&amp;quot;recipient_name&amp;quot;') // the chip is still there to take out
		expect(await stored(db, partyId, 'draw_email')).toBeUndefined()
	})

	it('refuses once the message has gone out', async () => {
		const { partyId, cookie } = await hostOf(db)
		await setPartyStatus(db, partyId, 'drawn')
		const res = await save(partyId, 'draw', cookie, { subject: 's', button_label: 'b', body_html: '<div>x</div>' })
		expect(res.status).toBe(409)
		expect(await stored(db, partyId, 'draw_email')).toBeUndefined()
	})

	it('logs who changed which message, never what it says', async () => {
		const { owner, partyId, cookie } = await hostOf(db)
		const lines: unknown[] = []
		vi.spyOn(console, 'log').mockImplementation(first => void lines.push(first))
		await save(partyId, 'reveal', cookie, { body_html: '<div>Secret words</div>' })
		await request(`/parties/${partyId}/messages/reveal/reset`, { cookie, form: {} })
		expect(lines).toEqual([
			expect.objectContaining({ event: 'party_message.updated', userId: owner.id, partyId, kind: 'reveal_page' }),
			expect.objectContaining({ event: 'party_message.reset', userId: owner.id, partyId, kind: 'reveal_page' }),
		])
		expect(JSON.stringify(lines)).not.toContain('Secret words')
	})
})

describe('preview, test and reset', () => {
	const db = testDb()

	it('previews in a dialog, which the editor script fills in, and shows no preview on the page', async () => {
		const { partyId, cookie } = await hostOf(db)
		const html = await (await request(`/parties/${partyId}/messages/draw`, { cookie })).text()
		expect(html).toContain(
			`<dialog id="preview-dialog" class="preview-dialog" aria-labelledby="preview-dialog-title" data-preview-url="/parties/${partyId}/messages/draw/preview">`
		)
		expect(html).not.toContain('<section id="preview"')
		expect(html).toContain('<button type="submit" name="intent" value="preview">')
	})

	it('sends the dialog only the preview of the draft, filled in, and saves nothing', async () => {
		const { partyId, cookie } = await hostOf(db)
		const form = {
			subject: 'Drawn: {{party_name}}',
			button_label: 'Peek',
			body_html: '<div>Hi <strong>{{guest_name}}</strong><script>alert(1)</script></div>',
		}
		const res = await request(`/parties/${partyId}/messages/draw/preview`, { cookie, form })
		expect(res.status).toBe(200)
		expect(res.headers.get('content-type')).toMatch(/^text\/html/)
		const html = await res.text()
		expect(html).toMatch(/^<p class="muted">With your name as the guest&#39;s\.<\/p><div class="message-preview">/)
		expect(html).not.toMatch(/<html|<form|<script|<h1/)
		expect(html).toContain('<div class="host-message"><p>Hi <strong>Olive Owner</strong></p></div>')
		expect(textOf(html)).toContain('Subject: Drawn: Xmas')
		expect(textOf(html)).toContain('Peek')
		expect(await stored(db, partyId, 'draw_email')).toBeUndefined()
	})

	it('tells the dialog what’s wrong with a draft', async () => {
		const { partyId, cookie } = await hostOf(db)
		const res = await request(`/parties/${partyId}/messages/draw/preview`, {
			cookie,
			form: { subject: '', button_label: 'Go', body_html: '<div>{{recipient_name}}</div>' },
		})
		expect(res.status).toBe(400)
		const text = textOf(await res.text())
		expect(text).toContain("It can't be previewed yet:")
		expect(text).toContain('Write a subject.')
		expect(text).toContain("Recipient's name can't go in this message.")
	})

	it('previews for the party’s hosts only, saying nothing to anyone else', async () => {
		const { partyId } = await hostOf(db)
		const guest = await sessionCookie(emailOf(await addMember(db, partyId)))
		const stranger = await sessionCookie(emailOf(await createUser(db)))
		const path = `/parties/${partyId}/messages/reveal/preview`
		for (const form of [{ body_html: '<div>x</div>' }, { body_html: '<div>{{nope}}</div>' }]) {
			expect((await request(path, { cookie: guest, form })).status).toBe(403)
			expect((await request(path, { cookie: stranger, form })).status).toBe(404)
		}
	})

	it('sends tests and no-script previews for hosts only, and has no test for the reveal page', async () => {
		const { owner, partyId, cookie } = await hostOf(db)
		const guest = await sessionCookie(emailOf(await addMember(db, partyId)))
		const draft = { subject: 'Hi', button_label: 'Go', body_html: '<div>Hi</div>' }
		for (const intent of ['test', 'preview'])
			expect((await save(partyId, 'invite', guest, { intent, ...draft })).status, intent).toBe(403)

		// The reveal page isn't an email: asking for a test just previews it.
		const reveal = await save(partyId, 'reveal', cookie, { intent: 'test', body_html: '<div>Hi</div>' })
		expect(reveal.status).toBe(200)
		expect(await db.select().from(messageTestSends).where(eq(messageTestSends.userId, owner.id)).all()).toEqual([])
	})

	it('previews a draft on the page without JavaScript, saving nothing', async () => {
		const { partyId, cookie } = await hostOf(db)
		const res = await save(partyId, 'draw', cookie, {
			intent: 'preview',
			subject: 'Drawn: {{party_name}}',
			button_label: 'Peek',
			body_html: '<div>Hi {{guest_name}}</div>',
		})
		expect(res.status).toBe(200)
		const html = await res.text()
		expect(html).toContain('<section id="preview"')
		const text = textOf(html)
		expect(text).toContain('Subject: Drawn: Xmas')
		expect(text).toContain('Hi Olive Owner')
		expect(text).toContain('Peek')
		expect(await stored(db, partyId, 'draw_email')).toBeUndefined()
	})

	it(`emails the host a test, at most ${HOURLY_TEST_EMAILS} an hour`, async () => {
		const { owner, partyId, cookie } = await hostOf(db)
		const form = { intent: 'test', subject: 'S', button_label: 'B', body_html: '<div>x</div>' }
		vi.spyOn(console, 'log').mockImplementation(() => {}) // the console mailer, and the audit log
		for (let i = 0; i < HOURLY_TEST_EMAILS; i++) {
			const res = await save(partyId, 'invite', cookie, form)
			expect(res.status).toBe(200)
			if (i === 0) expect(textOf(await res.text())).toContain(`Test sent to ${emailOf(owner)}.`)
		}
		const refused = await save(partyId, 'invite', cookie, form)
		expect(refused.status).toBe(429)
		expect(textOf(await refused.text())).toContain(
			`You've sent ${HOURLY_TEST_EMAILS} test emails in the last hour.`
		)
		expect(
			await db.select().from(messageTestSends).where(eq(messageTestSends.userId, owner.id)).all()
		).toHaveLength(HOURLY_TEST_EMAILS)
		expect(await stored(db, partyId, 'invite_email')).toBeUndefined()
	})

	it('previews an empty reveal note as nothing extra on the page', async () => {
		const { partyId, cookie } = await hostOf(db)
		const res = await save(partyId, 'reveal', cookie, { intent: 'preview', body_html: '' })
		const text = textOf(await res.text())
		expect(text).toContain("Nothing: the page shows only who they're buying for.")
		expect(text).toContain("as their recipient's")
	})

	it('lists the defaults on a drawn party as they are, and which can’t change now', async () => {
		const { owner, partyId } = await createDrawnPartyOf(db, 3)
		const text = textOf(
			await (
				await request(`/parties/${partyId}/messages`, { cookie: await sessionCookie(emailOf(owner)) })
			).text()
		)
		expect(text).toContain('None yet') // the reveal page's note
		expect(text).toContain("The default · can't change now")
	})

	it('won’t reset a message once it has gone out', async () => {
		const { owner, partyId } = await createDrawnPartyOf(db, 3)
		const cookie = await sessionCookie(emailOf(owner))
		expect((await request(`/parties/${partyId}/messages/draw/reset`, { cookie, form: {} })).status).toBe(409)
	})

	it('goes back to the default, confirmed on a page without the Popover API', async () => {
		const { partyId, cookie } = await hostOf(db)
		await save(partyId, 'draw', cookie, { subject: 's', button_label: 'b', body_html: '<div>x</div>' })
		const editor = await (await request(`/parties/${partyId}/messages/draw`, { cookie })).text()
		expect(editor).toContain(`href="/parties/${partyId}/messages/draw/reset"`)
		expect((await request(`/parties/${partyId}/messages/draw/reset`, { cookie })).status).toBe(200)
		const res = await request(`/parties/${partyId}/messages/draw/reset`, { cookie, form: {} })
		expect(res.headers.get('location')).toBe(`/parties/${partyId}/messages/draw?done=reset`)
		expect(await stored(db, partyId, 'draw_email')).toBeUndefined()
	})
})

describe('the hosts’ words, where they go', () => {
	const db = testDb()

	async function customise(partyId: PartyId, host: Actor, kind: PartyMessageKind, form: Record<string, string>) {
		const res = await save(
			partyId,
			{ invite_email: 'invite', draw_email: 'draw', reveal_page: 'reveal' }[kind],
			await sessionCookie(emailOf(host)),
			form
		)
		expect(res.status).toBe(303)
	}

	it('in invites, inside the app’s frame', async () => {
		const { owner, partyId } = await createTestParty(db, 'Xmas')
		await db.update(user).set({ name: 'Olive <O>' }).where(eq(user.id, owner.id))
		await customise(partyId, owner, 'invite_email', {
			subject: '{{inviter_name}} wants you at {{party_name}}',
			button_label: 'Count me in',
			body_html: '<div>Come along, it’s on {{swap_date}} with {{host_names}}.</div>',
		})
		const { sent, mailer } = captureMailer()
		await sendInvites({ db, mailer, baseUrl: BASE }, owner, {
			partyId,
			emails: ['ann@example.test'],
			role: 'owner',
		})
		expect(sent[0].subject).toBe('Olive <O> wants you at Xmas')
		expect(sent[0].text).toMatch(
			/^Come along, it’s on {2}with Olive <O>\.\n\nYou're invited as a co-host, to help run the party\.\n\nCount me in\nhttp:\/\/localhost:8787\/i\/\S+\n\nThe link is just for ann@example\.test and works until /
		)
		expect(sent[0].html).toContain('with Olive &lt;O&gt;.</p>')
		expect(sent[0].html).toContain('>Count me in</a>')
	})

	it('in draw emails, each with its own reader’s name and nobody else’s', async () => {
		const { owner, partyId, everyone } = await createPartyOf(db, 4, 'Xmas')
		await customise(partyId, owner, 'draw_email', {
			subject: 'Ho ho ho, {{guest_name}}',
			button_label: 'Who is it?',
			body_html: '<div>{{guest_name}}, log in to see.</div>',
		})
		await lockParty({ db }, owner, partyId)
		const { sent, mailer } = captureMailer()
		expect((await runDraw({ db, mailer, baseUrl: BASE }, owner, partyId)).ok).toBe(true)

		const names = ['Olive Owner', 'Guest 1', 'Guest 2', 'Guest 3']
		expect(sent.map(e => e.subject).sort()).toEqual(names.map(n => `Ho ho ho, ${n}`).sort())
		for (const email of sent) {
			const reader = names[everyone.findIndex(p => emailOf(p) === email.to)]
			for (const other of names.filter(n => n !== reader))
				expect(`${email.subject} ${email.text} ${email.html}`).not.toContain(other)
			expect(email.text).toContain(`Who is it?\n${BASE}/parties/${partyId}/recipient`)
		}
	})

	it('on the reveal page, to those with a recipient, as safe HTML under the strict policy', async () => {
		const { owner, partyId, guests } = await createDrawnPartyOf(db, 3, 'Xmas')
		await customise(partyId, owner, 'reveal_page', {
			body_html: '<div><strong>{{guest_name}}</strong>, get {{recipient_name}} something under {{budget}}!</div>',
		})
		const cookie = await sessionCookie(emailOf(guests[0]))
		const res = await request(`/parties/${partyId}/recipient`, { cookie })
		expect(res.headers.get('content-security-policy')).toBe(STRICT_CSP)
		const html = await res.text()
		expect(html).toMatch(/<p><strong>Guest 1<\/strong>, get (Olive Owner|Guest 2) something under \$50!<\/p>/)
		expect(html).not.toMatch(/\sstyle=/)
	})

	it('not on the reveal page of someone left out of the draw', async () => {
		const { owner, partyId } = await createPartyOf(db, 3, 'Xmas')
		const out = await addMember(db, partyId, { name: 'Out' })
		const { partyMembers } = await import('../../infrastructure/data/schema')
		await db
			.update(partyMembers)
			.set({ participates: false })
			.where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, out.id)))
		await customise(partyId, owner, 'reveal_page', { body_html: '<div>Have fun</div>' })
		await lockParty({ db }, owner, partyId)
		await runDraw({ db, mailer: captureMailer().mailer, baseUrl: BASE }, owner, partyId)
		const html = await (
			await request(`/parties/${partyId}/recipient`, { cookie: await sessionCookie(emailOf(out)) })
		).text()
		expect(html).not.toContain('host-message')
	})
})
