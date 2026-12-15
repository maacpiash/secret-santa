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
// Confirmations in popovers, and the pages that stand in for them in browsers without the
// Popover API (the CSS shows one or the other with `@supports selector(:popover-open)`).
import { createParty, expect, test, unique } from './fixtures'

test('deleting a party asks first, and needs DELETE typed exactly', async ({ host }) => {
	const { page } = host
	const name = unique('Doomed party')
	await createParty(host, name)
	// This browser has popovers: the button shows, not the stand-in page's link (there, but hidden).
	const link = page.getByRole('link', { name: 'Delete this party', includeHidden: true })
	await expect(link).toHaveCount(1)
	await expect(link).toBeHidden()
	const dialog = page.getByRole('dialog', { name: `Delete ${name}?` })
	await expect(dialog).toBeHidden()

	await page.getByRole('button', { name: 'Delete this party' }).click()
	await expect(dialog).toContainText('just you')
	await dialog.getByRole('button', { name: 'Keep the party' }).click()
	await expect(dialog).toBeHidden()

	await page.getByRole('button', { name: 'Delete this party' }).click()
	const confirm = dialog.getByLabel('Type DELETE to confirm')
	await confirm.fill('delete')
	await dialog.getByRole('button', { name: 'Delete the party' }).click()
	// The browser refuses the form: nothing is sent, and the dialog stays open.
	expect(await confirm.evaluate((input: HTMLInputElement) => input.validity.patternMismatch)).toBe(true)
	await expect(dialog).toBeVisible()
	await expect(page.getByRole('heading', { level: 1, name })).toBeAttached()

	await confirm.fill('DELETE')
	await dialog.getByRole('button', { name: 'Delete the party' }).click()
	await expect(page.getByText('The party has been deleted.')).toBeVisible()
	await expect(page.getByText(name)).toHaveCount(0)
})

test('without popovers, the delete link leads to a page that does the same', async ({ host }) => {
	const { page } = host
	const name = unique('Old browser party')
	const path = await createParty(host, name)
	await expect(page.getByRole('link', { name: 'Delete this party', includeHidden: true })).toHaveAttribute(
		'href',
		`${path}/delete`
	)

	await page.goto(`${path}/delete`)
	await expect(page.getByRole('heading', { level: 1, name: `Delete ${name}?` })).toBeVisible()
	await page.getByLabel('Type DELETE to confirm').fill('DELETE')
	await page.getByRole('button', { name: 'Delete the party' }).click()
	await expect(page.getByText('The party has been deleted.')).toBeVisible()
})

test('leaving a party asks first', async ({ host }) => {
	const { page } = host
	const name = unique('Leaving party')
	await createParty(host, name)
	const dialog = page.getByRole('dialog', { name: `Leave ${name}?` })
	await page.getByRole('button', { name: 'Leave this party' }).click()
	await expect(dialog).toContainText("You'll stop being a host, too.")
	await page.keyboard.press('Escape')
	await expect(dialog).toBeHidden()
	await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
})
