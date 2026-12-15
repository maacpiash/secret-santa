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
// A whole party, in real browsers, as the people in it use it: the host sets it up and invites
// people by email and by share link, they sign up, the host approves, locks and draws, and each
// sees only their own recipient. Then someone leaves, the hosts write a note for the reveal page,
// and the host deletes the party. The Vitest flow (tests/flows/party-lifecycle.test.ts) covers the
// same story over HTTP; this one presses the real buttons and fills in the real forms.
import { expect, type Person, test, unique } from './fixtures'

test.slow() // the longest spec: three times the usual time to finish

test('a party, from setting it up to deleting it', async ({ host, newPerson, inbox }) => {
	const partyName = unique('Office party')
	const { page } = host
	const at = (path = '') => `${partyPath}${path}`
	let partyPath = ''

	await test.step('the host creates the party', async () => {
		await page.getByRole('link', { name: 'Create a party' }).click()
		await page.getByLabel('Party name', { exact: true }).fill(partyName)
		await page.getByLabel('Budget per gift').fill('25')
		await page.getByLabel('Swap date').fill('2026-12-24')
		await page.getByRole('button', { name: 'Create party' }).click()
		await expect(page.getByRole('heading', { level: 1, name: partyName })).toBeVisible()
		partyPath = new URL(page.url()).pathname
		expect(partyPath).toMatch(/^\/parties\/[^/]+$/)
		await expect(page.getByRole('definition').filter({ hasText: '$25' })).toBeVisible()
	})

	const ann = await newPerson('Ann')
	const ben = await newPerson('Ben')
	const cat = await newPerson('Cat')

	await test.step('the host invites two people by email, and they join', async () => {
		await page.getByRole('link', { name: 'Invite by email' }).click()
		await page.getByLabel('Email addresses, one per line').fill(`${ann.email}\n${ben.email}`)
		await page.getByLabel('Invite as').selectOption('Guest')
		await page.getByRole('button', { name: 'Send invites' }).click()
		await expect(page.getByText('Sent 2 invites.')).toBeVisible()

		for (const person of [ann, ben]) {
			await person.open(await inbox.link(person.email, /^\/i\//))
			await expect(person.page.getByText(`${host.name} has invited you`)).toBeVisible()
			await person.page.getByRole('link', { name: 'Log in or sign up to accept' }).click()
			await person.logIn() // a new account: a code, then back to the invite
			await person.page.getByRole('button', { name: 'Join the party' }).click()
			await expect(person.page.getByRole('heading', { level: 1, name: partyName })).toBeVisible()
		}
	})

	await test.step('someone joins by the share link, and the host approves them', async () => {
		await page.goto(at())
		await page.getByRole('button', { name: 'Create a share link' }).click()
		const shareLink = await page.getByRole('textbox', { name: 'Share link' }).inputValue()
		expect(shareLink).toMatch(/^http:\/\/localhost:\d+\/p\//)

		await cat.open(new URL(shareLink).pathname)
		await cat.page.getByRole('link', { name: 'Log in or sign up to join' }).click()
		await cat.logIn()
		await cat.page.getByRole('button', { name: 'Ask to join' }).click()
		await expect(cat.page.getByText('A host needs to approve you')).toBeVisible()

		await page.reload()
		await expect(page.getByRole('heading', { name: 'Waiting for approval (1)' })).toBeVisible()
		await page.getByRole('listitem').filter({ hasText: 'Cat' }).getByRole('button', { name: 'Approve' }).click()
		await expect(page.getByRole('heading', { name: /People \(4\)/ })).toBeVisible()
	})

	await test.step('the host locks the party and draws names', async () => {
		await page.getByRole('button', { name: 'Lock the party' }).click()
		await expect(page.getByRole('definition').filter({ hasText: 'Locked' })).toBeVisible()

		// The confirmation is a popover: "Not yet" closes it, and nothing happens.
		const dialog = page.getByRole('dialog', { name: `Draw names for ${partyName}?` })
		await page.getByRole('button', { name: 'Draw names' }).click()
		await expect(dialog).toBeVisible()
		await dialog.getByRole('button', { name: 'Not yet' }).click()
		await expect(dialog).toBeHidden()

		await page.getByRole('button', { name: 'Draw names' }).click()
		await dialog.getByRole('button', { name: 'Draw names' }).click()
		await expect(page.getByRole('definition').filter({ hasText: 'Drawn' })).toBeVisible()
	})

	const people: Record<string, Person> = { [host.name]: host, Ann: ann, Ben: ben, Cat: cat }
	const drew: Record<string, string> = {}

	await test.step('everyone opens the link in their draw email and sees who they drew', async () => {
		for (const [name, person] of Object.entries(people)) {
			const email = await inbox.next(person.email, (e) => e.text.includes(`${at('/recipient')}\n`))
			await person.open(at('/recipient'))
			drew[name] = await recipientOf(person)
			// The email had a link, never the name.
			expect(email.text).not.toContain(drew[name])
		}
	})

	await test.step('the draw is one loop of all four, and nobody sees anyone else’s recipient', async () => {
		const names = Object.keys(people)
		for (const name of names) expect(drew[name]).not.toBe(name)
		expect(Object.values(drew).sort()).toEqual([...names].sort())
		let giver = host.name
		const seen = new Set<string>()
		for (const _ of names) {
			seen.add(giver)
			giver = drew[giver]
		}
		expect(giver).toBe(host.name)
		expect(seen.size).toBe(4)

		// The host's party page names everyone, so look for the reveal card instead: it's not there.
		await page.goto(at())
		await expect(page.getByRole('heading', { name: /People \(4\)/ })).toBeVisible()
		await expect(page.locator('.recipient')).toHaveCount(0)
		await expect(page.getByText('buying a gift for')).toHaveCount(0)
		// A guest's party page links to their own recipient, and names nobody's.
		await ann.page.goto(at())
		await expect(ann.page.getByRole('link', { name: "See who you're buying for" })).toBeVisible()
		await expect(ann.page.getByText(drew.Ann, { exact: true })).toHaveCount(0)
	})

	await test.step('a guest leaves: whoever drew them takes over their recipient, nobody else changes', async () => {
		const santaName = Object.keys(drew).find((name) => drew[name] === 'Ben')!
		const santa = people[santaName]

		await ben.page.goto(at())
		const dialog = ben.page.getByRole('dialog', { name: `Leave ${partyName}?` })
		await ben.page.getByRole('button', { name: 'Leave this party' }).click()
		await dialog.getByRole('button', { name: 'Stay in the party' }).click()
		await expect(dialog).toBeHidden()
		await ben.page.getByRole('button', { name: 'Leave this party' }).click()
		await dialog.getByRole('button', { name: 'Leave the party' }).click()
		await expect(ben.page.getByRole('heading', { name: 'Hi Ben 👋' })).toBeVisible()
		await expect(ben.page.getByText(partyName)).toHaveCount(0)

		// Ben's Santa is told by email, with a link only.
		const email = await inbox.next(santa.email, (e) => e.text.includes(at('/recipient')))
		expect(email.text).not.toContain(drew.Ben)
		await santa.open(at('/recipient'))
		expect(await recipientOf(santa)).toBe(drew.Ben)
		for (const name of Object.keys(drew).filter((n) => n !== santaName && n !== 'Ben')) {
			await people[name].page.goto(at('/recipient'))
			expect(await recipientOf(people[name])).toBe(drew[name])
		}
		const gone = await ben.page.goto(at('/recipient'))
		expect(gone?.status()).toBe(404)
		drew[santaName] = drew.Ben
		delete drew.Ben
	})

	await test.step('the host writes a note for the reveal page, in the editor, with fields', async () => {
		await page.goto(at())
		await page.getByRole('link', { name: 'Party messages' }).click()
		await page.getByRole('link', { name: /Note on the reveal page/ }).click()
		const editor = page.locator('trix-editor')
		await expect(editor).toBeVisible() // the script swapped the plain text box for the editor
		await editor.click()
		await page.keyboard.type('Ho ho ho, ')
		await insertField(page, "Guest's name")
		await page.keyboard.type('! This year you give to ')
		await insertField(page, "Recipient's name")
		await page.keyboard.type('.')
		await page.getByRole('button', { name: 'Save' }).click()
		await expect(page.getByRole('status')).toHaveText("Saved. It's used from now on.")

		// Each reader sees the note filled in with their own name and their own recipient only.
		for (const [name, person] of Object.entries(people).filter(([n]) => n !== 'Ben')) {
			await person.page.goto(at('/recipient'))
			const main = person.page.getByRole('main')
			await expect(main).toContainText(`Ho ho ho, ${name}! This year you give to ${drew[name]}.`)
			for (const other of Object.values(drew).filter((r) => r !== drew[name] && r !== name)) {
				await expect(main).not.toContainText(other)
			}
		}
	})

	await test.step('the host deletes the party, and it’s gone for everyone', async () => {
		await page.goto(at())
		const dialog = page.getByRole('dialog', { name: `Delete ${partyName}?` })
		await page.getByRole('button', { name: 'Delete this party' }).click()
		await expect(dialog).toContainText('Names have been drawn')
		await dialog.getByLabel('Type DELETE to confirm').fill('DELETE')
		await dialog.getByRole('button', { name: 'Delete the party' }).click()
		await expect(page.getByText('The party has been deleted.')).toBeVisible()

		for (const person of [host, ann, cat]) {
			await person.page.goto('/')
			await expect(person.page.getByText(partyName)).toHaveCount(0)
			expect((await person.page.goto(at('/recipient')))?.status()).toBe(404)
		}
	})
})

/** The name on the reveal card (before the hosts write a note). */
async function recipientOf(person: Person) {
	const card = person.page.locator('p.recipient')
	await expect(card).toBeVisible()
	return (await card.innerText()).trim()
}

/** Inserts a placeholder with the editor's Insert field menu, where the cursor is. */
async function insertField(page: Person['page'], label: string) {
	await page.getByRole('button', { name: 'Insert field ▾' }).click()
	await page.getByRole('menuitem', { name: label }).click()
}
