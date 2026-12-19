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
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
	addMember,
	captureMailer,
	createDrawnPartyOf,
	createTestParty,
	createUser,
	emailOf,
	pairingsOf,
	setPartyStatus,
	testDb,
} from '../../../tests/fixtures'
import { loadPartyMessage, type MessageDraft } from '../../application/party-message'
import type { PartyId, PartyMessageKind } from '../../domain/types'
import { parseMessageHtml } from '../../infrastructure/content/sanitise'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { messageTestSends, partyMessages } from '../../infrastructure/data/schema'
import { deleteAccount } from '../auth/delete-account' // a test may reach across features
import { getPartyMessages } from './get-party-messages'
import { parseMessageForm } from './message-form'
import { previewPartyMessage } from './preview-party-message'
import { resetPartyMessage } from './reset-party-message'
import { HOURLY_TEST_EMAILS, sendTestMessage } from './send-test-message'
import { updatePartyMessage } from './update-party-message'

const BASE = 'http://localhost:8787'

async function draft(
	kind: PartyMessageKind,
	bodyHtml: string,
	subject = 'Hello {{party_name}}',
	buttonLabel = 'Go'
): Promise<MessageDraft> {
	const parsed = await parseMessageForm(kind, { subject, buttonLabel, bodyHtml, bodyText: '' })
	if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors))
	return parsed.draft
}

const storedRow = (db: Db, partyId: PartyId, kind: PartyMessageKind) =>
	db
		.select()
		.from(partyMessages)
		.where(and(eq(partyMessages.partyId, partyId), eq(partyMessages.kind, kind)))
		.get()

describe('updatePartyMessage', () => {
	const db = testDb()

	it('saves the hosts’ own words, cleaned, and saves over them the next time', async () => {
		const { owner, partyId } = await createTestParty(db)
		const first = await draft('invite_email', '<div onclick="x">Hi <script>alert(1)</script>{{inviter_name}}</div>')
		expect(await updatePartyMessage({ db }, owner, { partyId, draft: first })).toEqual({ ok: true, value: null })
		expect(await storedRow(db, partyId, 'invite_email')).toMatchObject({
			subject: 'Hello {{party_name}}',
			buttonLabel: 'Go',
			bodyHtml: '<p>Hi {{inviter_name}}</p>',
			updatedBy: owner.id,
		})

		const coHost = await addMember(db, partyId, { role: 'owner' })
		await updatePartyMessage({ db }, coHost, {
			partyId,
			draft: await draft('invite_email', '<div>Second</div>', 'Two'),
		})
		expect(await storedRow(db, partyId, 'invite_email')).toMatchObject({
			subject: 'Two',
			bodyHtml: '<p>Second</p>',
			updatedBy: coHost.id,
		})
	})

	it('is for hosts only', async () => {
		const { partyId } = await createTestParty(db)
		const guest = await addMember(db, partyId)
		const stranger = await createUser(db)
		const d = await draft('reveal_page', '<div>x</div>')
		expect(await updatePartyMessage({ db }, guest, { partyId, draft: d })).toEqual({
			ok: false,
			error: 'forbidden',
		})
		expect(await updatePartyMessage({ db }, stranger, { partyId, draft: d })).toEqual({
			ok: false,
			error: 'party_not_found',
		})
		expect(await storedRow(db, partyId, 'reveal_page')).toBeUndefined()
	})

	it('only while the message can still go out', async () => {
		const { owner, partyId } = await createTestParty(db)
		const save = async (kind: PartyMessageKind) =>
			(await updatePartyMessage({ db }, owner, { partyId, draft: await draft(kind, '<div>x</div>') })).ok

		await setPartyStatus(db, partyId, 'locked')
		expect([await save('invite_email'), await save('draw_email'), await save('reveal_page')]).toEqual([
			false,
			true,
			true,
		])
		await setPartyStatus(db, partyId, 'drawn')
		expect([await save('invite_email'), await save('draw_email'), await save('reveal_page')]).toEqual([
			false,
			false,
			true,
		])
	})

	it('loses to a lock that lands between its check and its write', async () => {
		const { owner, partyId } = await createTestParty(db)
		const d = await draft('invite_email', '<div>x</div>')
		// The lock is sent as the use case starts writing, after it has checked the party is open.
		const lockingDb = new Proxy(db, {
			get(target, prop, receiver) {
				if (prop !== 'insert') return Reflect.get(target, prop, receiver) as unknown
				return (...args: Parameters<Db['insert']>) => {
					void setPartyStatus(db, partyId, 'locked')
					return target.insert(...args)
				}
			},
		})
		expect(await updatePartyMessage({ db: lockingDb }, owner, { partyId, draft: d })).toEqual({
			ok: false,
			error: 'not_editable',
		})
		expect(await storedRow(db, partyId, 'invite_email')).toBeUndefined()
	})
})

describe('resetPartyMessage', () => {
	const db = testDb()

	it('goes back to the default, and is fine when it already is', async () => {
		const { owner, partyId } = await createTestParty(db)
		await updatePartyMessage({ db }, owner, { partyId, draft: await draft('draw_email', '<div>Mine</div>') })
		expect((await loadPartyMessage(db, partyId, 'draw_email')).custom).toBe(true)
		expect(await resetPartyMessage({ db }, owner, { partyId, kind: 'draw_email' })).toEqual({
			ok: true,
			value: null,
		})
		expect((await loadPartyMessage(db, partyId, 'draw_email')).custom).toBe(false)
		expect(await resetPartyMessage({ db }, owner, { partyId, kind: 'draw_email' })).toEqual({
			ok: true,
			value: null,
		})
	})

	it('not once the message has gone out', async () => {
		const { owner, partyId } = await createTestParty(db)
		await updatePartyMessage({ db }, owner, { partyId, draft: await draft('draw_email', '<div>Mine</div>') })
		await setPartyStatus(db, partyId, 'drawn')
		expect(await resetPartyMessage({ db }, owner, { partyId, kind: 'draw_email' })).toEqual({
			ok: false,
			error: 'not_editable',
		})
		expect(await storedRow(db, partyId, 'draw_email')).toBeDefined()
	})
})

describe('getPartyMessages', () => {
	const db = testDb()

	it('says which are the hosts’ own, who saved them, and which can change', async () => {
		const { owner, partyId } = await createTestParty(db)
		const guest = await addMember(db, partyId)
		await updatePartyMessage({ db }, owner, { partyId, draft: await draft('reveal_page', '<div>Have fun</div>') })
		await setPartyStatus(db, partyId, 'locked')
		const result = await getPartyMessages({ db }, owner, partyId)
		expect(result.ok && result.value.messages).toEqual([
			{ kind: 'invite_email', custom: false, editable: false, updatedAt: null, updatedByName: null },
			{ kind: 'draw_email', custom: false, editable: true, updatedAt: null, updatedByName: null },
			{
				kind: 'reveal_page',
				custom: true,
				editable: true,
				updatedAt: expect.any(Date) as Date,
				updatedByName: 'Olive Owner',
			},
		])
		expect(await getPartyMessages({ db }, guest, partyId)).toEqual({ ok: false, error: 'forbidden' })
	})

	it('forgets who saved a message when they delete their account, and keeps the message', async () => {
		const { owner, partyId } = await createTestParty(db)
		const coHost = await addMember(db, partyId, { role: 'owner' })
		await updatePartyMessage({ db }, coHost, { partyId, draft: await draft('reveal_page', '<div>Hi</div>') })
		expect((await deleteAccount({ db, mailer: captureMailer().mailer, baseUrl: BASE }, coHost)).ok).toBe(true)
		expect(await storedRow(db, partyId, 'reveal_page')).toMatchObject({ bodyHtml: '<p>Hi</p>', updatedBy: null })
		const result = await getPartyMessages({ db }, owner, partyId)
		expect(result.ok && result.value.messages[2]).toMatchObject({ custom: true, updatedByName: null })
	})
})

describe('previewPartyMessage', () => {
	const db = testDb()

	it('fills in the saved message, or the default, with example values', async () => {
		const { owner, partyId } = await createTestParty(db, 'Xmas')
		const result = await previewPartyMessage({ db, baseUrl: BASE }, owner, { partyId, kind: 'invite_email' })
		expect(result.ok && result.value).toMatchObject({
			kind: 'invite_email',
			editable: true,
			custom: false,
			preview: {
				subject: 'Olive Owner invited you to Xmas on Secret Santa',
				buttonLabel: 'Accept the invite',
				html: '<p>Olive Owner has invited you to join &quot;Xmas&quot; on Secret Santa.</p>',
				emailText: expect.stringMatching(
					/^Olive Owner has invited you to join "Xmas" on Secret Santa\.\n\nAccept the invite\nhttp:\/\/localhost:8787\/parties\/.+\n\nThe link is just for .+@example\.test and works until/
				) as string,
			},
		})
	})

	it('previews a draft without saving it', async () => {
		const { owner, partyId } = await createTestParty(db, 'Xmas')
		const d = await draft(
			'draw_email',
			'<div>Hi {{guest_name}}: {{budget}} by {{swap_date}}, from {{host_names}}</div>',
			'{{party_name}}!'
		)
		const result = await previewPartyMessage({ db, baseUrl: BASE }, owner, {
			partyId,
			kind: 'draw_email',
			draft: d,
		})
		expect(result.ok && result.value.preview).toMatchObject({
			subject: 'Xmas!',
			html: '<p>Hi Olive Owner: $50 by , from Olive Owner</p>',
		}) // no swap date: empty
		expect(await storedRow(db, partyId, 'draw_email')).toBeUndefined()
	})

	it('shows a made-up recipient, never who anyone drew', async () => {
		const { owner, partyId, everyone } = await createDrawnPartyOf(db, 4)
		const names = await db.select({ id: user.id, name: user.name }).from(user).all()
		const drew = (await pairingsOf(db, partyId)).get(owner.id)!
		const d = await draft('reveal_page', '<div>{{recipient_name}}</div>')
		const result = await previewPartyMessage({ db, baseUrl: BASE }, owner, {
			partyId,
			kind: 'reveal_page',
			draft: d,
		})
		expect(result.ok && result.value.preview.html).toBe('<p>Your recipient</p>')
		expect(everyone.map((p) => p.id)).toContain(drew)
		expect(names.find((n) => n.id === drew)?.name).not.toBe('Your recipient')
	})
})

describe('sendTestMessage', () => {
	const db = testDb()

	it('sends the draft to the host only, marked as a test, linking to the party', async () => {
		const { owner, partyId } = await createTestParty(db, 'Xmas')
		const { sent, mailer } = captureMailer()
		const d = await draft(
			'invite_email',
			'<div>Hi from {{inviter_name}}</div>',
			'Come to {{party_name}}',
			'Yes please'
		)
		expect(await sendTestMessage({ db, mailer, baseUrl: BASE }, owner, { partyId, draft: d })).toEqual({
			ok: true,
			value: { to: emailOf(owner) },
		})
		expect(sent).toHaveLength(1)
		expect(sent[0]).toMatchObject({
			kind: 'invite',
			to: emailOf(owner),
			subject: '[Test] Come to Xmas',
			from: { localPart: 'xmas', name: 'Xmas' },
		})
		expect(sent[0].text).toContain('Hi from Olive Owner')
		expect(sent[0].text).toContain(`Yes please\n${BASE}/parties/${partyId}`)
		expect(sent[0].text).not.toContain('/i/') // no invite link: there's no invite
		expect(await storedRow(db, partyId, 'invite_email')).toBeUndefined()
	})

	it(`sends at most ${HOURLY_TEST_EMAILS} an hour per host`, async () => {
		const { owner, partyId } = await createTestParty(db)
		const coHost = await addMember(db, partyId, { role: 'owner' })
		const { sent, mailer } = captureMailer()
		const d = await draft('draw_email', '<div>x</div>')
		let at = new Date('2026-12-01T10:00:00Z')
		const send = (who = owner) =>
			sendTestMessage({ db, mailer, baseUrl: BASE, now: () => at }, who, { partyId, draft: d })

		// Ten at once: all go. The eleventh doesn't.
		const results = await Promise.all(Array.from({ length: HOURLY_TEST_EMAILS }, () => send()))
		expect(results.every((r) => r.ok)).toBe(true)
		expect(await send()).toEqual({ ok: false, error: 'too_many_tests' })
		expect(sent).toHaveLength(HOURLY_TEST_EMAILS)
		expect((await send(coHost)).ok).toBe(true) // each host has their own

		at = new Date('2026-12-01T11:00:01Z')
		expect((await send()).ok).toBe(true)
		expect(
			await db.select().from(messageTestSends).where(eq(messageTestSends.userId, owner.id)).all()
		).toHaveLength(1) // old rows go
	})

	it('only for emails that can still go out', async () => {
		const { owner, partyId } = await createTestParty(db)
		const { mailer } = captureMailer()
		const send = async (kind: PartyMessageKind) =>
			sendTestMessage({ db, mailer, baseUrl: BASE }, owner, {
				partyId,
				draft: { ...(await draft(kind, '<div>x</div>')), kind },
			})
		expect(await send('reveal_page')).toEqual({ ok: false, error: 'not_an_email' })
		await setPartyStatus(db, partyId, 'locked')
		expect(await send('invite_email')).toEqual({ ok: false, error: 'not_editable' })
	})
})

describe('parseMessageForm', () => {
	it('needs a subject, a button and a message for emails, within the limits', async () => {
		const parsed = await parseMessageForm('invite_email', {
			subject: ' ',
			buttonLabel: 'x'.repeat(61),
			bodyHtml: '<div><br></div>',
			bodyText: '',
		})
		expect(parsed).toMatchObject({
			ok: false,
			errors: {
				subject: 'Write a subject.',
				buttonLabel: "Keep it to 60 characters (it's 61).",
				body: 'Write a message, or go back to the default one.',
			},
		})
		const long = await parseMessageForm('reveal_page', {
			subject: '',
			buttonLabel: '',
			bodyHtml: `<div>${'é'.repeat(5_001)}</div>`,
			bodyText: '',
		})
		expect(long).toMatchObject({
			ok: false,
			errors: { body: "Keep the message to 5,000 characters (it's 5,001)." },
		})
		const styled = await parseMessageForm('reveal_page', {
			subject: '',
			buttonLabel: '',
			bodyHtml: '<div><strong>a</strong></div>'.repeat(1_000),
			bodyText: '',
		})
		expect(styled).toMatchObject({
			ok: false,
			errors: { body: expect.stringContaining('too much formatting') as string },
		})
	})

	it('lets the reveal page’s note be empty, with no subject or button', async () => {
		expect(
			await parseMessageForm('reveal_page', {
				subject: 'ignored',
				buttonLabel: 'ignored',
				bodyHtml: '',
				bodyText: '',
			})
		).toEqual({
			ok: true,
			draft: { kind: 'reveal_page', subject: null, buttonLabel: null, body: [] },
		})
	})

	it('refuses placeholders the message can’t use, wherever they are', async () => {
		const parsed = await parseMessageForm('draw_email', {
			subject: '{{recipient_name}}',
			buttonLabel: '{{nope}}',
			bodyHtml: '<div>{{inviter_name}} {{recipient_name}}</div>',
			bodyText: '',
		})
		expect(parsed).toMatchObject({
			ok: false,
			errors: {
				subject: "Recipient's name can't go in this message.",
				buttonLabel: "{{nope}} isn't a placeholder. Use the ones listed here.",
				body: "Inviter's name, Recipient's name can't go in this message.",
			},
		})
	})

	it('keeps the subject and button on one line', async () => {
		const parsed = await parseMessageForm('draw_email', {
			subject: 'Hi\r\nBcc: x@evil.example',
			buttonLabel: ' Go\n',
			bodyHtml: '<div>x</div>',
			bodyText: '',
		})
		expect(parsed.ok && parsed.draft).toMatchObject({ subject: 'Hi Bcc: x@evil.example', buttonLabel: 'Go' })
	})

	it('takes plain text without JavaScript', async () => {
		const parsed = await parseMessageForm('reveal_page', {
			subject: '',
			buttonLabel: '',
			bodyHtml: null,
			bodyText: 'Hi {{guest_name}}\n\n<b>Bye</b>',
		})
		expect(parsed.ok && parsed.draft.body).toEqual(
			await parseMessageHtml('<div>Hi {{guest_name}}</div><div>&lt;b&gt;Bye&lt;/b&gt;</div>')
		)
	})
})
