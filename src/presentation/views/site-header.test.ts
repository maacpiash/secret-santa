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
// The header on every page for someone logged in (layout.tsx), and the menus (menu.tsx): popovers
// with no script, so the strict CSP still holds.
import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import {
	addMember,
	createDrawnPartyOf,
	createPartyOf,
	createUser,
	emailOf,
	platformOwner,
	sessionCookie,
	testDb,
} from '../../../tests/fixtures'
import { STRICT_CSP } from '../security-headers'

const BASE = 'http://localhost:8787'
const get = (path: string, cookie?: string) =>
	exports.default.fetch(new Request(`${BASE}${path}`, { headers: cookie ? { cookie } : {}, redirect: 'manual' }))

/** The header's HTML, or undefined. */
const headerOf = (html: string) => /<header class="site-header">[\s\S]*?<\/header>/.exec(html)?.[0]

describe('the site header', () => {
	const db = testDb()

	it('says who is logged in, with buttons for their account and to log out', async () => {
		const cookie = await sessionCookie(emailOf(await createUser(db, 'user', 'Ann <b>Smith</b>')))
		const res = await get('/', cookie)
		expect(res.headers.get('content-security-policy')).toBe(STRICT_CSP)
		const html = await res.text()
		const header = headerOf(html)
		expect(header).toContain(
			'<span class="logged-in-as" title="Ann &lt;b&gt;Smith&lt;/b&gt;">Logged in as <strong>Ann &lt;b&gt;Smith&lt;/b&gt;</strong>'
		)
		expect(header).toContain('<a href="/account" class="icon-button" aria-label="Your account"')
		expect(header).not.toContain('class="menu-button"')
		// Log out asks first, in a popover; without the Popover API, the plain form logs out at once.
		expect(header).toContain('popovertarget="logout-dialog" aria-label="Log out"')
		expect(header).toContain('<dialog id="logout-dialog" popover="auto" aria-labelledby="logout-dialog-title">')
		expect(header).toContain(
			'<form method="post" action="/logout"><button class="primary" type="submit">Log out</button></form>'
		)
		expect(header).toMatch(
			/<form method="post" action="\/logout" class="inline without-popover"><button type="submit"/
		)
		expect(header).not.toContain('/platform')
		expect(html).not.toContain('<script')
	})

	it('is on every page, links to Platform for the platform owner only', async () => {
		const owner = await sessionCookie((await platformOwner(db)).email)
		for (const path of ['/', '/account', '/platform']) {
			expect(headerOf(await (await get(path, owner)).text())).toContain(
				'<a href="/platform" class="icon-button" aria-label="Platform"'
			)
		}
		const organiser = await sessionCookie(emailOf(await createUser(db, 'organiser')))
		expect(headerOf(await (await get('/', organiser)).text())).not.toContain('/platform')
	})

	it('is not there for someone logged out', async () => {
		const res = await get('/login')
		expect(res.status).toBe(200)
		expect(headerOf(await res.text())).toBeUndefined()
	})
})

describe("the People list's menus", () => {
	const db = testDb()

	it("holds each person's actions while the party is open", async () => {
		const { partyId, owner, guests } = await createPartyOf(db, 2)
		const html = await (await get(`/parties/${partyId}`, await sessionCookie(emailOf(owner)))).text()
		const menu = new RegExp(
			`<div id="member-menu-${guests[0].id}" popover="auto" class="menu-list">([\\s\\S]*?)</div>`
		).exec(html)?.[1]
		expect(html).toContain(`popovertarget="member-menu-${guests[0].id}" aria-label="Actions for Guest 1"`)
		expect(menu).toContain('<button type="submit">Make host</button>')
		expect(menu).toContain('<button type="submit">Leave out of draw</button>')
		expect(menu).toContain('<button type="submit">Remove</button>')
		expect(menu).not.toContain('class="inline"')
		expect(html).not.toContain('<script')
	})

	it('keeps approving out of the menu, and removing after the draw on its own page', async () => {
		const open = await createPartyOf(db, 2)
		await addMember(db, open.partyId, { status: 'pending', name: 'Pat Pending' })
		const openHtml = await (await get(`/parties/${open.partyId}`, await sessionCookie(emailOf(open.owner)))).text()
		expect(openHtml).toMatch(
			/<form method="post" action="[^"]+\/approve" class="inline"><button type="submit">Approve<\/button>/
		)

		const drawn = await createDrawnPartyOf(db, 3)
		const html = await (await get(`/parties/${drawn.partyId}`, await sessionCookie(emailOf(drawn.owner)))).text()
		const menu = new RegExp(`<div id="member-menu-${drawn.guests[0].id}"[^>]*>([\\s\\S]*?)</div>`).exec(html)?.[1]
		expect(menu).toContain(`<a href="/parties/${drawn.partyId}/members/${drawn.guests[0].id}/remove">Remove…</a>`)
		expect(menu).not.toContain('Leave out of draw')
	})
})
