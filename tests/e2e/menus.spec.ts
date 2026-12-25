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
// The popover menus (src/presentation/views/menu.tsx) and the header's log-out dialog: no script,
// so the browser does all of it.
import { createParty, expect, test, unique } from './fixtures'

test('the header asks before logging out, and closes on Escape, a click elsewhere or Stay logged in', async ({
	host,
}) => {
	const { page } = host
	const logOut = page.getByRole('button', { name: 'Log out' })
	const dialog = page.getByRole('dialog', { name: 'Are you sure you want to log out?' })
	await expect(dialog).toBeHidden()

	await logOut.click()
	await expect(dialog).toBeVisible()
	await page.keyboard.press('Escape')
	await expect(dialog).toBeHidden()

	await logOut.click()
	await page.getByRole('heading', { level: 1 }).click()
	await expect(dialog).toBeHidden()

	await logOut.click()
	await dialog.getByRole('button', { name: 'Stay logged in' }).click()
	await expect(dialog).toBeHidden()

	// Logging out for real would end the session every test shares.
	await page.getByRole('link', { name: 'Your account' }).click()
	await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible()
})

test("a person's ⋯ menu holds the actions for them, and they work", async ({ host }) => {
	const { page } = host
	await createParty(host, unique('Menu party'))
	const menu = page.getByRole('button', { name: `Actions for ${host.name}` })
	const leaveOut = page.getByRole('button', { name: 'Leave out of draw' })
	await expect(leaveOut).toBeHidden()

	await menu.click()
	await expect(page.getByRole('button', { name: 'Make guest' })).toBeVisible()
	await leaveOut.click()
	await expect(page.getByRole('heading', { name: /People \(1\)/ })).toContainText('0 in the draw')
	await expect(page.getByRole('listitem').filter({ hasText: host.name })).toContainText('not in the draw')

	await menu.click()
	await page.getByRole('button', { name: 'Put in draw' }).click()
	await expect(page.getByRole('heading', { name: /People \(1\)/ })).toContainText('1 in the draw')
})

test("opening a person's menu closes the log-out dialog", async ({ host }) => {
	const { page } = host
	await createParty(host, unique('Two popovers'))
	const dialog = page.getByRole('dialog', { name: 'Are you sure you want to log out?' })
	await page.getByRole('button', { name: 'Log out' }).click()
	await expect(dialog).toBeVisible()
	await page.getByRole('button', { name: `Actions for ${host.name}` }).click()
	await expect(page.getByRole('button', { name: 'Make guest' })).toBeVisible()
	await expect(dialog).toBeHidden()
})
