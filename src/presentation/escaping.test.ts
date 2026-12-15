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
// Names are typed by users and shown to other users: in page text, in form values, and in emails.
// A party, a host and guests named with markup must come out as text everywhere.
import { exports } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
	addMember,
	captureMailer,
	createPartyWithShareLink,
	emailOf,
	inviteByEmail,
	sessionCookie,
	testDb,
} from '../../tests/fixtures'
import { sendInvites } from '../features/invites/send-invites'
import { user } from '../infrastructure/data/auth-schema'

const BASE = 'http://localhost:8787'
// Breaks out of text (<img ...>) and out of quoted attributes ("' then >).
const EVIL = `"'><img src=x onerror=alert(1)>`

const get = (path: string, cookie?: string) =>
	exports.default.fetch(new Request(`${BASE}${path}`, { headers: cookie ? { cookie } : {}, redirect: 'manual' }))

/** Markup the app never writes itself, so finding it means a name got through unescaped. */
function expectEscaped(html: string, where: string) {
	expect(html, where).not.toContain('<img')
	expect(html, where).not.toContain(`"'>`)
}

describe('names with markup', () => {
	const db = testDb()

	it('are shown as text on every page that shows names', async () => {
		const { owner, partyId, token } = await createPartyWithShareLink(db, EVIL)
		await db.update(user).set({ name: EVIL }).where(eq(user.id, owner.id))
		const guest = await addMember(db, partyId, { name: EVIL })
		await addMember(db, partyId, { name: EVIL, status: 'pending' })
		const inviteToken = await inviteByEmail(db, owner, partyId, `evil-${crypto.randomUUID()}@example.test`)
		const ownerCookie = await sessionCookie(emailOf(owner))
		const guestCookie = await sessionCookie(emailOf(guest))

		const pages: [string, string?][] = [
			['/', ownerCookie],
			[`/parties/${partyId}`, ownerCookie],
			[`/parties/${partyId}`, guestCookie],
			[`/parties/${partyId}/edit`, ownerCookie],
			[`/parties/${partyId}/invites`, ownerCookie],
			[`/parties/${partyId}/leave`, guestCookie],
			[`/p/${token}`],
			[`/i/${inviteToken}`],
			['/account', ownerCookie],
			['/account/delete', ownerCookie],
		]
		for (const [path, cookie] of pages) {
			const res = await get(path, cookie)
			expect(res.status, path).toBe(200)
			const html = await res.text()
			expectEscaped(html, path)
			// The name is there, as text: the test would prove nothing if the page didn't show it.
			expect(html, path).toContain('&lt;img src=x onerror=alert(1)&gt;')
		}
	})

	it('are text in invite emails', async () => {
		const { owner, partyId } = await createPartyWithShareLink(db, EVIL)
		await db.update(user).set({ name: EVIL }).where(eq(user.id, owner.id))
		const { sent, mailer } = captureMailer()
		await sendInvites({ db, mailer, baseUrl: BASE }, owner, {
			partyId,
			emails: [`ann-${crypto.randomUUID()}@example.test`],
			role: 'guest',
		})

		expect(sent).toHaveLength(1)
		expectEscaped(sent[0].html ?? '', 'invite email (HTML part)')
		expect(sent[0].html).toContain('&lt;img src=x onerror=alert(1)&gt;')
		// The subject and text part are plain text, so the name appears as typed (and on one line).
		expect(sent[0].subject).toContain(EVIL)
	})
})
