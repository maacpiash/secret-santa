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
// HTTP checks for the share-link landing page, logged out (the path a new friend takes).
import { exports } from 'cloudflare:workers'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
	addMember,
	createDrawnPartyOf,
	createPartyOf,
	createPartyWithShareLink,
	createUser,
	emailOf,
	getMember,
	pairingsOf,
	sessionCookie,
	setPartyStatus,
	testDb,
} from '../../../tests/fixtures'
import type { Actor, PartyId } from '../../domain/types'
import { parties, partyMembers } from '../../infrastructure/data/schema'

const BASE = 'http://localhost:8787'
const get = (path: string) => exports.default.fetch(new Request(`${BASE}${path}`, { redirect: 'manual' }))
const as = (path: string, cookie: string, method = 'GET') =>
	exports.default.fetch(
		new Request(`${BASE}${path}`, { method, headers: { cookie, origin: BASE }, redirect: 'manual' })
	)

describe('GET /p/:token (logged out)', () => {
	const db = testDb()

	it('shows the party, offers login and sets the join cookie', async () => {
		const { token } = await createPartyWithShareLink(db, 'Family Christmas')
		const res = await get(`/p/${token}`)

		expect(res.status).toBe(200)
		expect(res.headers.get('cache-control')).toBe('no-store')
		const html = await res.text()
		expect(html).toContain('Family Christmas')
		expect(html).toContain(`/login?next=${encodeURIComponent(`/p/${token}`)}`)
		// Plain name on http://localhost; signed, so its value isn't the bare token.
		expect(res.headers.getSetCookie().some(c => c.startsWith('join=') && c.includes('HttpOnly'))).toBe(true)
	})

	it("says so when the link doesn't work or the party is closed, without a cookie", async () => {
		const bad = await get('/p/not-a-real-token')
		expect(bad.status).toBe(404)
		expect(bad.headers.getSetCookie()).toEqual([])

		const { partyId, token } = await createPartyWithShareLink(db)
		await setPartyStatus(db, partyId, 'locked')
		const closed = await get(`/p/${token}`)
		expect(closed.status).toBe(410)
		expect(closed.headers.getSetCookie()).toEqual([])
	})

	it('sends a logged-out POST to login, coming back to the link', async () => {
		const { token } = await createPartyWithShareLink(db)
		const res = await exports.default.fetch(
			new Request(`${BASE}/p/${token}`, { method: 'POST', headers: { Origin: BASE }, redirect: 'manual' })
		)
		expect(res.status).toBe(302)
		expect(res.headers.get('location')).toBe(`/login?next=${encodeURIComponent(`/p/${token}`)}`)
	})
})

describe('after the draw (HTTP)', () => {
	const db = testDb()

	it('offers leaving, and removal through a confirmation page that explains the takeover', async () => {
		const { owner, partyId, guests } = await createDrawnPartyOf(db, 4)
		const host = await sessionCookie(emailOf(owner))

		const partyPage = await (await as(`/parties/${partyId}`, host)).text()
		expect(partyPage).toContain(`href="/parties/${partyId}/members/${guests[0].id}/remove"`)
		expect(partyPage).toContain('popovertarget="leave-dialog"')

		const confirm = await as(`/parties/${partyId}/members/${guests[0].id}/remove`, host)
		expect(confirm.status).toBe(200)
		expect(await confirm.text()).toContain('whoever was buying for them will buy for their recipient instead')

		const guest = await sessionCookie(emailOf(guests[1]))
		expect((await as(`/parties/${partyId}/members/${guests[0].id}/remove`, guest)).status).toBe(403)
		expect(await (await as(`/parties/${partyId}/leave`, guest)).text()).toContain(
			'whoever was buying for you will buy for your recipient instead'
		)
	})
})

describe('the share link, logged in', () => {
	const db = testDb()

	it('takes members to the party, and keeps out someone a host removed', async () => {
		const { owner, partyId, token } = await createPartyWithShareLink(db)
		const guest = await addMember(db, partyId)
		const host = await sessionCookie(emailOf(owner))
		const guestCookie = await sessionCookie(emailOf(guest))

		const member = await as(`/p/${token}`, guestCookie)
		expect(member.status).toBe(302)
		expect(member.headers.get('location')).toBe(`/parties/${partyId}`)

		const remove = `/parties/${partyId}/members/${guest.id}/remove`
		expect((await as(remove, host)).headers.get('location')).toBe(`/parties/${partyId}`) // no page before the draw
		expect((await as(remove, host, 'POST')).headers.get('location')).toBe(`/parties/${partyId}`)
		const again = await as(remove, host, 'POST')
		expect(again.status).toBe(404)
		expect(await again.text()).toContain('Not in the party')

		for (const method of ['GET', 'POST']) {
			const res = await as(`/p/${token}`, guestCookie, method)
			expect(res.status, method).toBe(403)
			expect(await res.text(), method).toContain('removed from this party')
		}
	})

	it("says so when a logged-in visitor's link doesn't work", async () => {
		const cookie = await sessionCookie(emailOf(await createUser(db)))
		expect((await as('/p/not-a-real-token', cookie, 'POST')).status).toBe(404)
	})
})

describe('leaving, when you can’t', () => {
	const db = testDb()

	it("is a 404 for someone who isn't in the party", async () => {
		const { partyId } = await createPartyOf(db, 3)
		const stranger = await sessionCookie(emailOf(await createUser(db)))
		expect((await as(`/parties/${partyId}/leave`, stranger)).status).toBe(404)
	})

	it('says to ask a host while the party is locked', async () => {
		const { partyId, guests } = await createPartyOf(db, 3)
		await setPartyStatus(db, partyId, 'locked')
		const res = await as(`/parties/${partyId}/leave`, await sessionCookie(emailOf(guests[0])))
		expect(res.status).toBe(409)
		expect(await res.text()).toContain('Ask a host to unlock it')
	})

	it('keeps the only host from leaving', async () => {
		const { owner, partyId } = await createPartyOf(db, 3)
		const res = await as(`/parties/${partyId}/leave`, await sessionCookie(emailOf(owner)), 'POST')
		expect(res.status).toBe(409)
		expect(await res.text()).toContain('Make someone else a host first')
	})
})

describe('leaving and removing, as they read', () => {
	const db = testDb()
	// Allowed at any stage, even once names are drawn.
	const makeCoHost = async (partyId: PartyId, member: Actor) => {
		await db
			.update(partyMembers)
			.set({ role: 'owner' })
			.where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, member.id)))
		return member
	}

	it('lets someone waiting withdraw their request', async () => {
		const { partyId } = await createPartyOf(db, 3)
		const pending = await addMember(db, partyId, { status: 'pending' })
		const html = await (await as(`/parties/${partyId}/leave`, await sessionCookie(emailOf(pending)))).text()
		expect(html).toContain('Withdraw your request to join')
	})

	it('warns a co-host they stop being a host, before and after the draw', async () => {
		for (const party of [await createPartyOf(db, 3), await createDrawnPartyOf(db, 3)]) {
			const coHost = await makeCoHost(party.partyId, party.guests[0])
			const html = await (
				await as(`/parties/${party.partyId}/leave`, await sessionCookie(emailOf(coHost)))
			).text()
			expect(html.replaceAll('&#39;', "'")).toContain("You'll stop being a host, too.")
		}
	})

	it("won't remove a host, or someone already gone, and can't leave a removed person out of the draw", async () => {
		const { owner, partyId, guests } = await createDrawnPartyOf(db, 4)
		const host = await sessionCookie(emailOf(owner))
		const coHost = await makeCoHost(partyId, guests[1])
		const hostRemoval = await as(`/parties/${partyId}/members/${coHost.id}/remove`, host)
		expect(hostRemoval.status).toBe(409)

		expect((await as(`/parties/${partyId}/members/${guests[0].id}/remove`, host, 'POST')).status).toBe(303)
		expect((await as(`/parties/${partyId}/members/${guests[0].id}/remove`, host)).status).toBe(404)
		await setPartyStatus(db, partyId, 'open')
		const res = await exports.default.fetch(
			new Request(`${BASE}/parties/${partyId}/members/${guests[0].id}/participates`, {
				method: 'POST',
				headers: { cookie: host, origin: BASE, 'content-type': 'application/x-www-form-urlencoded' },
				body: 'participates=0',
				redirect: 'manual',
			})
		)
		expect(res.status).toBe(404)
	})

	it('lets someone left out of the draw leave a drawn party, leaving the draw as it was', async () => {
		const { partyId, everyone, guests } = await createPartyOf(db, 4)
		const outsider = guests[2]
		await db
			.update(partyMembers)
			.set({ participates: false })
			.where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, outsider.id)))
		await setPartyStatus(db, partyId, 'locked')
		const host = await sessionCookie(emailOf(everyone[0]))
		expect((await as(`/parties/${partyId}/draw`, host, 'POST')).status).toBe(303)
		const before = await pairingsOf(db, partyId)

		expect((await as(`/parties/${partyId}/leave`, await sessionCookie(emailOf(outsider)), 'POST')).status).toBe(303)
		expect(await pairingsOf(db, partyId)).toEqual(before)
		expect((await db.select().from(parties).where(eq(parties.id, partyId)).get())?.status).toBe('drawn')
	})

	it('repairs the loop when someone leaves a drawn party, and cancels the draw when too few are left', async () => {
		const big = await createDrawnPartyOf(db, 4)
		expect(
			(await as(`/parties/${big.partyId}/leave`, await sessionCookie(emailOf(big.guests[0])), 'POST')).status
		).toBe(303)
		expect((await db.select().from(parties).where(eq(parties.id, big.partyId)).get())?.status).toBe('drawn')

		const small = await createDrawnPartyOf(db, 3)
		expect(
			(await as(`/parties/${small.partyId}/leave`, await sessionCookie(emailOf(small.guests[0])), 'POST')).status
		).toBe(303)
		expect((await db.select().from(parties).where(eq(parties.id, small.partyId)).get())?.status).not.toBe('drawn')
	})
})

describe('making someone a host (HTTP)', () => {
	const db = testDb()
	const roleOf = async (partyId: PartyId, member: Actor) => (await getMember(db, partyId, member.id))?.role
	const coHost = (partyId: PartyId, member: Actor, cookie: string, value: '0' | '1') =>
		exports.default.fetch(
			new Request(`${BASE}/parties/${partyId}/members/${member.id}/co-host`, {
				method: 'POST',
				headers: { cookie, origin: BASE, 'content-type': 'application/x-www-form-urlencoded' },
				body: new URLSearchParams({ coHost: value }),
				redirect: 'manual',
			})
		)

	it('lets a host make a guest a host and back, back to the party page each time', async () => {
		const { owner, partyId, guests } = await createPartyOf(db, 3)
		const host = await sessionCookie(emailOf(owner))
		for (const [value, role] of [
			['1', 'owner'],
			['0', 'guest'],
		] as const) {
			const res = await coHost(partyId, guests[0], host, value)
			expect(res.status, value).toBe(303)
			expect(res.headers.get('location'), value).toBe(`/parties/${partyId}`)
			expect(await roleOf(partyId, guests[0]), value).toBe(role)
		}
	})

	it("is for hosts only, and keeps the party's last host", async () => {
		const { owner, partyId, guests } = await createPartyOf(db, 3)
		const guest = await sessionCookie(emailOf(guests[0]))
		expect((await coHost(partyId, guests[1], guest, '1')).status).toBe(403)
		expect(await roleOf(partyId, guests[1])).toBe('guest')

		const lastHost = await coHost(partyId, owner, await sessionCookie(emailOf(owner)), '0')
		expect(lastHost.status).toBe(409)
		expect(await lastHost.text()).toContain('A party needs a host')
		expect(await roleOf(partyId, owner)).toBe('owner')
	})
})
