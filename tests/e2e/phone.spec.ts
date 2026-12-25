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
// On a phone-sized screen: nothing wider than the screen, and the menus open on it.
import { createParty, expect, test, unique } from './fixtures'

test.use({ viewport: { width: 375, height: 740 }, isMobile: false })

/** True when the page doesn't scroll sideways. */
const fits = (page: import('@playwright/test').Page) =>
	page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

test('the pages fit the screen, and the menus open inside it', async ({ host, newPerson, inbox }) => {
	const { page } = host
	const visitor = await newPerson('Visitor')
	await visitor.page.goto('/login')
	expect(await fits(visitor.page), '/login').toBe(true)

	expect(await fits(page), '/').toBe(true)
	const path = await createParty(host, unique('A party with quite a long name for a small screen'))
	expect(await fits(page), 'the party page').toBe(true)

	// A name near the 60-character limit ends in … in the header, and the buttons keep their room.
	const longName = 'Maximiliana '.repeat(5).trim()
	const guest = await newPerson(longName, { email: `long-name-${crypto.randomUUID().slice(0, 8)}@example.test` })
	await guest.page.setViewportSize({ width: 375, height: 740 })
	await page.getByRole('link', { name: 'Invite by email' }).click()
	await page.getByLabel('Email addresses, one per line').fill(guest.email)
	await page.getByRole('button', { name: 'Send invites' }).click()
	await guest.open(await inbox.link(guest.email, /^\/i\//))
	await guest.page.getByRole('link', { name: 'Log in or sign up to accept' }).click()
	await guest.logIn()
	await guest.page.getByRole('button', { name: 'Join the party' }).click()
	await guest.page.goto('/')
	expect(await fits(guest.page), 'the header with a long name').toBe(true)
	const name = guest.page.getByTitle(longName)
	expect(await name.evaluate(element => element.scrollWidth > element.clientWidth), 'the name is cut short').toBe(
		true
	)
	for (const button of [
		guest.page.getByRole('link', { name: 'Your account' }),
		guest.page.getByRole('button', { name: 'Log out' }),
	]) {
		const box = (await button.boundingBox())!
		expect(box.x + box.width, 'a header button').toBeLessThanOrEqual(375)
	}
	await page.goto(path)

	for (const [button, item] of [
		['Log out', page.getByRole('button', { name: 'Stay logged in' })],
		[`Actions for ${host.name}`, page.getByRole('button', { name: 'Make guest' })],
	] as const) {
		await page.getByRole('button', { name: button }).click()
		const box = (await item.boundingBox())!
		expect(box.x, `${button}: left edge`).toBeGreaterThanOrEqual(0)
		expect(box.x + box.width, `${button}: right edge`).toBeLessThanOrEqual(375)
		await page.keyboard.press('Escape')
	}

	await page.goto(`${path}/messages/reveal`)
	await expect(page.locator('trix-editor')).toBeVisible()
	expect(await fits(page), 'the message editor').toBe(true)
})
