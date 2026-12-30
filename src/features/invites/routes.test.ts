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
// HTTP checks for the invite landing page, logged out (the path a new invitee takes).
import { exports } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
	addMember,
	createTestParty,
	createUser,
	emailOf,
	inviteByEmail,
	sessionCookie,
	setPartyStatus,
	testDb,
} from '../../../tests/fixtures'
import type { Db } from '../../infrastructure/data/client'
import { invites } from '../../infrastructure/data/schema'
import { sha256Hex } from '../../infrastructure/security/tokens'
import { MAX_INVITES_PER_SEND } from './email-list'

const BASE = 'http://localhost:8787'
const get = (path: string) => exports.default.fetch(new Request(`${BASE}${path}`, { redirect: 'manual' }))

function request(path: string, opts: { cookie?: string; form?: Record<string, string> } = {}) {
	const headers = new Headers({ origin: BASE })
	if (opts.cookie) headers.set('cookie', opts.cookie)
	const body = opts.form ? new URLSearchParams(opts.form) : undefined
	if (body) headers.set('content-type', 'application/x-www-form-urlencoded')
	return exports.default.fetch(
		new Request(`${BASE}${path}`, { method: body ? 'POST' : 'GET', headers, body, redirect: 'manual' })
	)
}

const inviteWith = async (db: Db, token: string) =>
	(await db
		.select()
		.from(invites)
		.where(eq(invites.tokenHash, await sha256Hex(token)))
		.get())!

describe('GET /i/:token (logged out)', () => {
	const db = testDb()

	it('shows the invite, asks to log in with the invited address, and sets the join cookie', async () => {
		const { owner, partyId } = await createTestParty(db, 'Family Christmas')
		const token = await inviteByEmail(db, owner, partyId, 'friend@example.com')
		const res = await get(`/i/${token}`)

		expect(res.status).toBe(200)
		expect(res.headers.get('cache-control')).toBe('no-store')
		const html = await res.text()
		expect(html).toContain('Family Christmas')
		expect(html).toContain('friend@example.com')
		expect(html).toContain(`/login?next=${encodeURIComponent(`/i/${token}`)}`)
		expect(res.headers.getSetCookie().some(c => c.startsWith('join=') && c.includes('HttpOnly'))).toBe(true)
	})

	it("says so when the link doesn't work, without a cookie", async () => {
		const res = await get('/i/not-a-real-token')
		expect(res.status).toBe(404)
		expect(res.headers.getSetCookie()).toEqual([])
	})
})

describe('GET /parties/:id/invites?sent=…', () => {
	const db = testDb()

	it('only shows whole, non-negative counts no bigger than one send', async () => {
		const { owner, partyId } = await createTestParty(db)
		const cookie = await sessionCookie(emailOf(owner))
		const res = await exports.default.fetch(
			new Request(`${BASE}/parties/${partyId}/invites?sent=1e9&members=-3&pending=1.5`, { headers: { cookie } })
		)
		const html = await res.text()
		expect(html).toContain('Sent 50 invites.')
		expect(html).not.toContain('already')
	})
})

describe('the invite link, once it stops working', () => {
	const db = testDb()

	it('says so when it has expired', async () => {
		const { owner, partyId } = await createTestParty(db)
		const token = await inviteByEmail(db, owner, partyId, `late-${crypto.randomUUID()}@example.test`)
		await db
			.update(invites)
			.set({ expiresAt: new Date(Date.now() - 1000) })
			.where(eq(invites.id, (await inviteWith(db, token)).id))
		const res = await get(`/i/${token}`)
		expect(res.status).toBe(410)
		expect(await res.text()).toContain('Invite expired')
	})

	it('says so when the party has been locked', async () => {
		const { owner, partyId } = await createTestParty(db)
		const token = await inviteByEmail(db, owner, partyId, `locked-${crypto.randomUUID()}@example.test`)
		await setPartyStatus(db, partyId, 'locked')
		const res = await get(`/i/${token}`)
		expect(res.status).toBe(410)
		expect(await res.text()).toContain('Party closed')
	})

	it('takes someone who has accepted it straight to the party', async () => {
		const { owner, partyId } = await createTestParty(db)
		const friend = await createUser(db)
		const token = await inviteByEmail(db, owner, partyId, emailOf(friend))
		const cookie = await sessionCookie(emailOf(friend))
		expect((await request(`/i/${token}`, { cookie, form: {} })).status).toBe(303)
		const res = await request(`/i/${token}`, { cookie })
		expect(res.status).toBe(302)
		expect(res.headers.get('location')).toBe(`/parties/${partyId}`)
	})
})

describe('POST /parties/:id/invites', () => {
	const db = testDb()

	it.each([
		['not-an-email, ok@example.test', 'look like email addresses: not-an-email'],
		[
			Array.from({ length: MAX_INVITES_PER_SEND + 1 }, (_, i) => `p${i}@example.test`).join(', '),
			`more than ${MAX_INVITES_PER_SEND} addresses.`,
		],
		['  ', 'Enter at least one email address.'],
	])('keeps the form and says what to fix: %s', async (emails, error) => {
		const { owner, partyId } = await createTestParty(db)
		const res = await request(`/parties/${partyId}/invites`, {
			cookie: await sessionCookie(emailOf(owner)),
			form: { emails, role: 'owner' },
		})
		expect(res.status).toBe(400)
		const html = await res.text()
		expect(html).toContain(error)
		expect(html).toMatch(/value="owner"[^>]*selected/) // the co-host choice is kept
	})

	it("is a 404 for someone who isn't in the party, whether or not the form is filled in", async () => {
		const { partyId } = await createTestParty(db)
		const cookie = await sessionCookie(emailOf(await createUser(db)))
		for (const emails of ['', 'friend@example.test']) {
			const res = await request(`/parties/${partyId}/invites`, { cookie, form: { emails } })
			expect(res.status, emails).toBe(404)
		}
		expect((await request(`/parties/${partyId}/invites`, { cookie })).status).toBe(404)
	})

	it('refuses to send once the party is locked', async () => {
		const { owner, partyId } = await createTestParty(db)
		await setPartyStatus(db, partyId, 'locked')
		const res = await request(`/parties/${partyId}/invites`, {
			cookie: await sessionCookie(emailOf(owner)),
			form: { emails: 'friend@example.test' },
		})
		expect(res.status).toBe(409)
		expect(await res.text()).toContain('Party locked')
	})
})

describe('resending and revoking a party invite', () => {
	const db = testDb()

	it('resends, then revokes, then says the invite is gone', async () => {
		const { owner, partyId } = await createTestParty(db)
		const cookie = await sessionCookie(emailOf(owner))
		const token = await inviteByEmail(db, owner, partyId, `friend-${crypto.randomUUID()}@example.test`)
		const invitePath = `/parties/${partyId}/invites/${(await inviteWith(db, token)).id}`

		const resent = await request(`${invitePath}/resend`, { cookie, form: {} })
		expect(resent.headers.get('location')).toBe(`/parties/${partyId}/invites?resent=1`)
		expect(await (await request(`/parties/${partyId}/invites?resent=1`, { cookie })).text()).toContain(
			'Sent again with a new link.'
		)

		const revoked = await request(`${invitePath}/revoke`, { cookie, form: {} })
		expect(revoked.headers.get('location')).toBe(`/parties/${partyId}/invites`)

		for (const action of ['resend', 'revoke']) {
			const gone = await request(`${invitePath}/${action}`, { cookie, form: {} })
			expect(gone.status, action).toBe(404)
			expect(await gone.text(), action).toContain('Invite not found')
		}
	})

	it('is for hosts only', async () => {
		const { owner, partyId } = await createTestParty(db)
		const guest = await addMember(db, partyId)
		const token = await inviteByEmail(db, owner, partyId, `friend-${crypto.randomUUID()}@example.test`)
		const invitePath = `/parties/${partyId}/invites/${(await inviteWith(db, token)).id}`
		const cookie = await sessionCookie(emailOf(guest))
		for (const action of ['resend', 'revoke'])
			expect((await request(`${invitePath}/${action}`, { cookie, form: {} })).status, action).toBe(403)
	})
})

describe('the invites page and invite link, as they read', () => {
	const db = testDb()

	it('says what one send did, in the singular too', async () => {
		const { owner, partyId } = await createTestParty(db)
		const cookie = await sessionCookie(emailOf(owner))
		const page = async (query: string) =>
			(await (await request(`/parties/${partyId}/invites?${query}`, { cookie })).text()).replaceAll('&#39;', "'")
		expect(await page('sent=1')).toContain('Sent 1 invite.')
		const none = await page('sent=0&members=2&pending=1')
		expect(none).toContain('No new invites sent.')
		expect(none).toContain('2 people are already in the party.')
		expect(none).toContain('1 person already has an invite')
	})

	it('marks an expired invite, and says nobody new can join once the party is locked', async () => {
		const { owner, partyId } = await createTestParty(db)
		const cookie = await sessionCookie(emailOf(owner))
		const token = await inviteByEmail(db, owner, partyId, `late-${crypto.randomUUID()}@example.test`)
		await db
			.update(invites)
			.set({ expiresAt: new Date(Date.now() - 1000) })
			.where(eq(invites.id, (await inviteWith(db, token)).id))
		expect(await (await request(`/parties/${partyId}/invites`, { cookie })).text()).toMatch(/·\s*expired/)

		await setPartyStatus(db, partyId, 'locked')
		expect(await (await request(`/parties/${partyId}/invites`, { cookie })).text()).toContain('nobody new can join')
	})

	it('tells someone invited as a co-host so', async () => {
		const { owner, partyId } = await createTestParty(db)
		const token = await inviteByEmail(db, owner, partyId, `cohost-${crypto.randomUUID()}@example.test`, 'owner')
		expect(await (await get(`/i/${token}`)).text()).toContain('as a co-host')
	})

	it('refuses to resend once the party is locked', async () => {
		const { owner, partyId } = await createTestParty(db)
		const token = await inviteByEmail(db, owner, partyId, `friend-${crypto.randomUUID()}@example.test`)
		await setPartyStatus(db, partyId, 'locked')
		const res = await request(`/parties/${partyId}/invites/${(await inviteWith(db, token)).id}/resend`, {
			cookie: await sessionCookie(emailOf(owner)),
			form: {},
		})
		expect(res.status).toBe(409)
	})

	it('accepting twice is fine, and refused once the party has closed', async () => {
		const { owner, partyId } = await createTestParty(db)
		const friend = await createUser(db)
		const cookie = await sessionCookie(emailOf(friend))
		const token = await inviteByEmail(db, owner, partyId, emailOf(friend))
		for (let i = 0; i < 2; i++) expect((await request(`/i/${token}`, { cookie, form: {} })).status).toBe(303)

		const late = await createUser(db)
		const lateToken = await inviteByEmail(db, owner, partyId, emailOf(late))
		await setPartyStatus(db, partyId, 'locked')
		const res = await request(`/i/${lateToken}`, { cookie: await sessionCookie(emailOf(late)), form: {} })
		expect(res.status).toBe(410)
	})
})
