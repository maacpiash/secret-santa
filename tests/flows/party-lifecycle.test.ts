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
// A whole party, as the people in it use it: a host sets it up and invites people by email and by
// share link, they sign up, the host approves, locks and draws, and each sees only their own
// recipient. Then someone leaves after the draw, and the host deletes the party.
// Every request goes through the whole app; every email is read from what the app sent.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createUser, emailOf, fakeSiteverify, testDb } from '../fixtures'
import { BASE, Browser, fresh, Inbox, textIn } from './browser'

afterEach(() => vi.restoreAllMocks())

/** Who each person drew, read from their own reveal page (`<p class="recipient">`). */
async function recipientOf(person: Browser, partyId: string) {
	const page = await person.get(`/parties/${partyId}/recipient`)
	expect(page.status).toBe(200)
	return textIn(page.html, /<p class="recipient">([\s\S]*?)<\/p>/)
}

/**
 * Runs a party from nothing to drawn through the app, as its people would: returns everyone's
 * browser, by name, and who each one drew (read from their own reveal page only).
 */
async function drawnParty() {
	const db = testDb()
	const inbox = new Inbox()
	fakeSiteverify()

	// The host is an organiser with an account already, so logs in by the emailed link.
	const hostActor = await createUser(db, 'organiser', 'Hana Host')
	const host = new Browser(inbox, emailOf(hostActor))
	expect((await host.logIn('Hana Host')).path).toBe('/')

	const created = await host.post('/parties', {
		name: 'Office party',
		budget: '25',
		swapDate: '2026-12-24',
		emailName: '',
	})
	const partyId = /^\/parties\/([^/]+)$/.exec(created.path)?.[1]
	expect(partyId, created.path).toBeDefined()
	expect(created.html).toContain('Office party')

	// Two by email.
	const ann = new Browser(inbox, fresh('ann'))
	const ben = new Browser(inbox, fresh('ben'))
	const invited = await host.post(`/parties/${partyId}/invites`, {
		emails: `${ann.email}\n${ben.email}`,
		role: 'guest',
	})
	expect(invited.html).toContain('Sent 2 invites.')

	for (const [person, name] of [
		[ann, 'Ann'],
		[ben, 'Ben'],
	] as const) {
		const invite = inbox.link(person.email, /^\/i\//)
		expect(inbox.latest(person.email).text).toContain('Hana Host')
		expect((await person.get(invite)).html).toContain('Office party')
		const back = await person.logIn(name, invite) // a new account: a code, then back to the invite
		expect(back.path).toBe(invite)
		const accepted = await person.post(invite)
		expect(accepted.path).toBe(`/parties/${partyId}`)
	}

	// One by the share link, posted in a group chat: they wait for the host.
	const shared = await host.post(`/parties/${partyId}/share-link`)
	const shareLink = new URL(/(http:\/\/localhost:8787\/p\/[A-Za-z0-9_-]+)/.exec(shared.html)?.[1] ?? BASE).pathname
	expect(shareLink).toMatch(/^\/p\//)
	expect(shared.path).toBe(`/parties/${partyId}`) // reached by redirect: a refresh reloads, and makes no new link
	expect((await host.get(`/parties/${partyId}`)).html).not.toContain(shareLink)
	const cat = new Browser(inbox, fresh('cat'))
	expect((await cat.get(shareLink)).html).toContain('Office party')
	expect((await cat.logIn('Cat', shareLink)).path).toBe(shareLink)
	const asked = await cat.post(shareLink)
	expect(asked.path).toBe(`/parties/${partyId}`)
	expect(asked.html).toContain('A host needs to approve you')

	// The host approves Cat, locks, and draws.
	const approve = /action="(\/parties\/[^"]+\/members\/[^"]+\/approve)"/.exec(
		(await host.get(`/parties/${partyId}`)).html
	)?.[1]
	expect(approve).toBeDefined()
	await host.post(approve!)
	expect((await host.post(`/parties/${partyId}/lock`)).html).toContain('Locked')
	expect((await host.get(`/parties/${partyId}/draw`)).html).toContain('4')
	const drawn = await host.post(`/parties/${partyId}/draw`)
	expect(drawn.path).toBe(`/parties/${partyId}`)
	expect(drawn.html).toContain('Drawn')

	const people = { Hana: host, Ann: ann, Ben: ben, Cat: cat }
	const drew: Record<string, string> = {}
	for (const [name, person] of Object.entries(people)) {
		// The draw email: a link, never the name.
		expect(inbox.link(person.email, /\/recipient$/)).toBe(`/parties/${partyId}/recipient`)
		drew[name] = (await recipientOf(person, partyId!))!
	}
	return { db, inbox, partyId: partyId!, people, drew }
}

describe('a party, from setting it up to the draw', () => {
	it('ends with everyone in one loop, each seeing only their own recipient', async () => {
		const { inbox, people, drew } = await drawnParty()
		const names = Object.keys(people)

		// Everyone drew someone else, and everyone is drawn exactly once...
		for (const name of names) expect(drew[name]).not.toContain(name)
		const fullNames = { Hana: 'Hana Host', Ann: 'Ann', Ben: 'Ben', Cat: 'Cat' }
		const nameOf = (full: string) => names.find(n => fullNames[n as keyof typeof fullNames] === full)!
		expect(Object.values(drew).map(nameOf).sort()).toEqual([...names].sort())

		// ...in one loop of all four, not two pairs.
		let at = 'Hana'
		const seen = new Set<string>()
		for (let i = 0; i < names.length; i++) {
			seen.add(at)
			at = nameOf(drew[at])
		}
		expect(at).toBe('Hana')
		expect(seen.size).toBe(4)

		// No email names anyone's recipient.
		for (const email of inbox.sent.filter(e => e.text.includes('/recipient'))) {
			const giver = Object.entries(people).find(([, p]) => p.email === email.to)![0]
			expect(email.text).not.toContain(drew[giver])
		}
	})

	it('shows hosts who is in the party and the draw, never who drew whom', async () => {
		const { partyId, people, drew } = await drawnParty()
		const hostPage = (await people.Hana.get(`/parties/${partyId}`)).html
		expect(hostPage).toContain('People (4)')
		// The People list names everyone, so look for the reveal card: it's only on the reveal page.
		expect(hostPage).not.toContain('class="recipient"')
		expect(hostPage).not.toContain('buying a gift for')
		// A guest's party page names nobody's recipient but links to their own.
		const annPage = (await people.Ann.get(`/parties/${partyId}`)).html
		expect(annPage).toContain(`/parties/${partyId}/recipient`)
		expect(annPage).not.toContain(drew.Ann)
	})
})

describe('after the draw', () => {
	it('when a guest leaves, whoever drew them takes over their recipient; nobody else changes', async () => {
		const { inbox, partyId, people, drew } = await drawnParty()
		const santaOfBen = Object.keys(drew).find(n => drew[n] === 'Ben')!
		const santa = people[santaOfBen as keyof typeof people]
		const before = inbox.to(santa.email).length

		const left = await people.Ben.post(`/parties/${partyId}/leave`)
		expect(left.path).toBe('/')
		expect(left.html).not.toContain('Office party')

		// Ben's Santa is told (by email, with a link only) and now buys for Ben's recipient.
		expect(inbox.to(santa.email).length).toBe(before + 1)
		expect(inbox.latest(santa.email).text).not.toContain(drew.Ben)
		expect(await recipientOf(santa, partyId)).toBe(drew.Ben)
		for (const name of ['Hana', 'Ann', 'Cat'].filter(n => n !== santaOfBen)) {
			expect(await recipientOf(people[name as keyof typeof people], partyId)).toBe(drew[name])
		}
		expect((await people.Ben.get(`/parties/${partyId}/recipient`)).status).toBe(404)
	})

	it('when the host deletes the party, it’s gone for everyone', async () => {
		const { partyId, people } = await drawnParty()
		expect((await people.Ann.post(`/parties/${partyId}/delete`, { confirm: 'DELETE' })).status).toBe(403) // guests can't

		const deleted = await people.Hana.post(`/parties/${partyId}/delete`, { confirm: 'DELETE' })
		expect(deleted.path).toBe('/?deleted=1')
		expect(deleted.html).toContain('The party has been deleted.')
		for (const person of Object.values(people)) {
			expect((await person.get(`/parties/${partyId}/recipient`)).status).toBe(404)
			expect((await person.get('/')).html).not.toContain('Office party')
		}
	})
})
