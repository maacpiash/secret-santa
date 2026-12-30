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
// HTTP checks for the platform pages (the platform owner only) and the organiser invite link.
import { exports } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
	addMember,
	captureMailer,
	createTestParty,
	createUser,
	emailOf,
	platformOwner,
	sessionCookie,
	testDb,
} from '../../../tests/fixtures'
import type { IsoDate } from '../../domain/types'
import { user } from '../../infrastructure/data/auth-schema'
import type { Db } from '../../infrastructure/data/client'
import { invites, parties, partyMembers } from '../../infrastructure/data/schema'
import { STRICT_CSP } from '../../presentation/security-headers'
import { isEligibleToSignUp } from '../auth/sign-up-eligibility' // a test may reach across features
import { inviteOrganiser } from './invite-organiser'
import { revokeOrganiserInvite } from './revoke-organiser-invite'

const BASE = 'http://localhost:8787'

function request(path: string, opts: { cookie?: string; form?: Record<string, string> } = {}) {
	const headers = new Headers({ origin: BASE })
	if (opts.cookie) headers.set('cookie', opts.cookie)
	const body = opts.form ? new URLSearchParams(opts.form) : undefined
	if (body) headers.set('content-type', 'application/x-www-form-urlencoded')
	return exports.default.fetch(
		new Request(`${BASE}${path}`, { method: body ? 'POST' : 'GET', headers, body, redirect: 'manual' })
	)
}

const ownerCookie = async (db: Db) => sessionCookie((await platformOwner(db)).email)

async function inviteToken(db: Db, email: string) {
	const { sent, mailer } = captureMailer()
	const result = await inviteOrganiser({ db, mailer, baseUrl: BASE }, (await platformOwner(db)).actor, { email })
	if (!result.ok || result.value.outcome !== 'invited') throw new Error(JSON.stringify(result))
	return { token: /\/o\/([A-Za-z0-9_-]+)/.exec(sent[0].text)![1], inviteId: result.value.inviteId }
}

describe('/platform', () => {
	const db = testDb()
	const pages = ['/platform', '/platform/organisers', `/platform/organisers/${crypto.randomUUID()}/remove`]
	const posts = [
		'/platform/organisers/invite',
		`/platform/organisers/invites/x/resend`,
		`/platform/organisers/invites/x/revoke`,
		`/platform/organisers/x/remove`,
	]

	it('sends logged-out visitors to log in', async () => {
		const res = await request('/platform')
		expect(res.status).toBe(302)
		expect(res.headers.get('location')).toBe(`/login?next=${encodeURIComponent('/platform')}`)
	})

	it.each(['organiser', 'user'] as const)('is a 404 for an %s, pages and actions alike', async role => {
		const cookie = await sessionCookie(emailOf(await createUser(db, role)))
		for (const path of pages) expect((await request(path, { cookie })).status, path).toBe(404)
		for (const path of posts)
			expect((await request(path, { cookie, form: { email: 'x@example.test' } })).status, path).toBe(404)
		// Nothing was sent: no invite exists for that address.
		expect(await db.select().from(user).where(eq(user.email, 'x@example.test')).get()).toBeUndefined()
	})

	it('shows the platform owner every party, with the strict CSP and no scripts', async () => {
		const { owner } = await createTestParty(db, 'Seen from the platform')
		const cookie = await ownerCookie(db)
		for (const path of ['/platform', '/platform/organisers']) {
			const res = await request(path, { cookie })
			expect(res.status, path).toBe(200)
			expect(res.headers.get('content-security-policy'), path).toBe(STRICT_CSP)
			const html = await res.text()
			expect(html, path).not.toMatch(/<script|<style|\sstyle=|\son[a-z]+=/i)
			if (path === '/platform') {
				expect(html).toContain('Seen from the platform')
				expect(html).toContain(emailOf(owner))
			}
		}
		const home = await (await request('/', { cookie })).text()
		expect(home).toContain('href="/platform"')
	})

	it("doesn't show the platform link to anyone else", async () => {
		const cookie = await sessionCookie(emailOf(await createUser(db, 'organiser')))
		expect(await (await request('/', { cookie })).text()).not.toContain('href="/platform"')
	})

	it('invites an organiser from the form, and says what happened', async () => {
		const cookie = await ownerCookie(db)
		const email = `Form-${crypto.randomUUID()}@Example.test`
		const sent = await request('/platform/organisers/invite', { cookie, form: { email: `  ${email} ` } })
		expect(sent.status).toBe(303)
		expect(sent.headers.get('location')).toBe('/platform/organisers?done=invited')
		const page = await (await request('/platform/organisers?done=invited', { cookie })).text()
		expect(page).toContain('Invite sent.')
		expect(page).toContain(email.toLowerCase()) // stored lowercased

		const again = await request('/platform/organisers/invite', { cookie, form: { email } })
		expect(again.headers.get('location')).toBe('/platform/organisers?done=already_invited')

		const bad = await request('/platform/organisers/invite', { cookie, form: { email: 'not an email' } })
		expect(bad.status).toBe(400)
		expect(await bad.text()).toContain('look like an email address.')

		const empty = await request('/platform/organisers/invite', { cookie, form: { email: '  ' } })
		expect(empty.status).toBe(400)
		expect(await empty.text()).toContain('Enter an email address.')
	})

	it('resends and revokes an invite, and says so once it’s gone', async () => {
		const cookie = await ownerCookie(db)
		const { inviteId } = await inviteToken(db, `resend-${crypto.randomUUID()}@example.test`)
		const invitePath = `/platform/organisers/invites/${inviteId}`

		const resent = await request(`${invitePath}/resend`, { cookie, form: {} })
		expect(resent.headers.get('location')).toBe('/platform/organisers?done=resent')
		const revoked = await request(`${invitePath}/revoke`, { cookie, form: {} })
		expect(revoked.headers.get('location')).toBe('/platform/organisers?done=revoked')

		for (const action of ['resend', 'revoke']) {
			const gone = await request(`${invitePath}/${action}`, { cookie, form: {} })
			expect(gone.status, action).toBe(404)
			expect(await gone.text(), action).toContain('Invite not found')
		}
	})

	it("says so when the person to remove isn't an organiser", async () => {
		const someone = await createUser(db)
		const cookie = await ownerCookie(db)
		for (const form of [undefined, {}]) {
			const res = await request(`/platform/organisers/${someone.id}/remove`, { cookie, form })
			expect(res.status).toBe(404)
			expect(await res.text()).toContain('Not an organiser')
		}
	})

	it('lists a party’s swap date and who’s waiting, links parties the owner is in, and marks expired invites', async () => {
		const { partyId } = await createTestParty(db, 'Waiting party')
		await db
			.update(parties)
			.set({ swapDate: '2026-12-20' as IsoDate })
			.where(eq(parties.id, partyId))
		await addMember(db, partyId, { status: 'pending' })
		const owner = await platformOwner(db)
		await db.insert(partyMembers).values({
			partyId,
			userId: owner.actor.id,
			role: 'guest',
			status: 'approved',
			source: 'link',
			joinedAt: new Date(),
			approvedAt: new Date(),
		})
		const { inviteId } = await inviteToken(db, `late-${crypto.randomUUID()}@example.test`)
		await db
			.update(invites)
			.set({ expiresAt: new Date(Date.now() - 1000) })
			.where(eq(invites.id, inviteId))

		const cookie = await ownerCookie(db)
		const overview = await (await request('/platform', { cookie })).text()
		expect(overview).toMatch(/Waiting party[\s\S]*· Sun, 20 Dec 2026[\s\S]*1 waiting for approval/)
		expect(overview).toContain(`<a href="/parties/${partyId}">`)
		expect(await (await request('/platform/organisers', { cookie })).text()).toMatch(/·\s*expired/)
	})

	it('shows nothing for a notice it doesn’t know', async () => {
		const cookie = await ownerCookie(db)
		const html = await (await request('/platform/organisers?done=constructor', { cookie })).text()
		expect(html).not.toContain('function')
		expect(html).toContain('<h1>Organisers</h1>')
	})

	it('removes an organiser through the confirmation page', async () => {
		const organiser = await createUser(db, 'organiser', 'Olga Organiser')
		const cookie = await ownerCookie(db)
		const confirm = await request(`/platform/organisers/${organiser.id}/remove`, { cookie })
		expect(await confirm.text()).toContain('Stop Olga Organiser being an organiser?')
		const res = await request(`/platform/organisers/${organiser.id}/remove`, { cookie, form: {} })
		expect(res.headers.get('location')).toBe('/platform/organisers?done=removed')
		expect((await db.select({ role: user.role }).from(user).where(eq(user.id, organiser.id)).get())?.role).toBe(
			'user'
		)
	})
})

describe('/o/:token', () => {
	const db = testDb()

	it('shows the invite to a logged-out visitor and sets the join cookie, so they can sign up', async () => {
		const email = `new-${crypto.randomUUID()}@example.test`
		const { token, inviteId } = await inviteToken(db, email)
		const res = await request(`/o/${token}`)
		expect(res.status).toBe(200)
		expect(res.headers.get('cache-control')).toBe('no-store')
		const html = await res.text()
		expect(html).toContain('Become an organiser')
		expect(html).toContain(email)
		expect(html).toContain(`/login?next=${encodeURIComponent(`/o/${token}`)}`)
		expect(res.headers.getSetCookie().some(c => c.startsWith('join=') && c.includes('HttpOnly'))).toBe(true)

		// The sign-up gate lets that address (and only it) create an account, while the invite is live.
		expect(await isEligibleToSignUp(db, email, { kind: 'invite', token })).toBe(true)
		expect(await isEligibleToSignUp(db, 'someone-else@example.test', { kind: 'invite', token })).toBe(false)
		await revokeOrganiserInvite({ db }, (await platformOwner(db)).actor, inviteId)
		expect(await isEligibleToSignUp(db, email, { kind: 'invite', token })).toBe(false)
	})

	it("says so when the link doesn't work, without a cookie", async () => {
		const res = await request('/o/not-a-real-token')
		expect(res.status).toBe(404)
		expect(res.headers.getSetCookie()).toEqual([])
	})

	it('says so when the invite has expired', async () => {
		const { token, inviteId } = await inviteToken(db, `late-${crypto.randomUUID()}@example.test`)
		await db
			.update(invites)
			.set({ expiresAt: new Date(Date.now() - 1000) })
			.where(eq(invites.id, inviteId))
		const res = await request(`/o/${token}`)
		expect(res.status).toBe(410)
		expect(await res.text()).toContain('Invite expired')
	})

	it('makes the invited person an organiser, who can then create a party', async () => {
		const someone = await createUser(db)
		const { token } = await inviteToken(db, emailOf(someone))
		const cookie = await sessionCookie(emailOf(someone))
		expect((await request('/parties/new', { cookie })).status).toBe(404) // not yet

		expect(await (await request(`/o/${token}`, { cookie })).text()).toContain(`action="/o/${token}"`)
		const res = await request(`/o/${token}`, { cookie, form: {} })
		expect(res.status).toBe(303)
		expect(res.headers.get('location')).toBe('/')

		expect((await request('/parties/new', { cookie })).status).toBe(200)
		expect((await request(`/o/${token}`, { cookie })).headers.get('location')).toBe('/') // opening it again
	})

	it('refuses someone logged in with another address', async () => {
		const invited = await createUser(db)
		const other = await createUser(db)
		const { token } = await inviteToken(db, emailOf(invited))
		const cookie = await sessionCookie(emailOf(other))
		expect(await (await request(`/o/${token}`, { cookie })).text()).toContain(`re logged in as ${emailOf(other)}`)
		expect((await request(`/o/${token}`, { cookie, form: {} })).status).toBe(403)
	})
})
