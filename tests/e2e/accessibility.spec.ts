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
// An automated accessibility check (axe) of the pages people use most. It finds what a machine
// can (names, labels, contrast, structure), not everything: it's no substitute for trying a page
// with a keyboard and a screen reader.
import AxeBuilder from '@axe-core/playwright'
import { createParty, expect, type Person, test, unique } from './fixtures'

async function expectNoViolations(person: Person, label: string) {
	const { violations } = await new AxeBuilder({ page: person.page }).analyze()
	const found = violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
	expect(found, `accessibility problems on ${label}`).toEqual([])
}

test('the login page', async ({ newPerson }) => {
	const visitor = await newPerson('Visitor')
	await visitor.page.goto('/login')
	await expectNoViolations(visitor, '/login')
})

test("a host's pages", async ({ host }) => {
	test.slow() // eight full scans: slow in Firefox when every browser runs at once
	const { page } = host
	await expectNoViolations(host, 'my parties')
	await page.goto('/parties/new')
	await expectNoViolations(host, 'the new party form')
	const path = await createParty(host, unique('Accessible party'))
	await expectNoViolations(host, 'the party page')
	await page.getByRole('button', { name: 'Menu ▾' }).click()
	await expectNoViolations(host, 'the party page, menu open')
	await page.keyboard.press('Escape')
	await page.getByRole('button', { name: 'Delete this party' }).click()
	await expectNoViolations(host, 'the delete dialog')
	await page.goto(`${path}/invites`)
	await expectNoViolations(host, 'the invites page')
	await page.goto(`${path}/messages/reveal`)
	await expect(page.locator('trix-editor')).toBeVisible()
	await expectNoViolations(host, 'the message editor')
	await page.goto('/account')
	await expectNoViolations(host, 'the account page')
})
