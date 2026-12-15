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
// Part of the global setup (server.ts), once the app is up: the platform owner signs up and
// invites the organiser who hosts every spec's parties, who accepts, through the real pages. The
// organiser's login is saved for the specs (HOST_STATE). One shared host, not one per test: the
// owner can send only a few invites a minute. Here rather than in a setup project, because a
// `--ui` window doesn't run a setup project unless it's ticked too.
import { chromium, expect } from '@playwright/test'
import { PLATFORM_OWNER_EMAIL } from './env'
import { Inbox } from './inbox'
import { HOST, HOST_STATE, newBrowser, Person } from './people'

export async function createAccounts() {
	const browser = await chromium.launch()
	const problems: string[] = []
	const inbox = new Inbox()
	const person = async (name: string, email: string) =>
		new Person(name, email, await (await newBrowser(browser, problems)).newPage(), inbox)
	try {
		const owner = await person('Pat Owner', PLATFORM_OWNER_EMAIL)
		await owner.page.goto('/')
		await owner.logIn() // a new account: by code
		await expect(owner.page.getByRole('heading', { name: 'Hi Pat Owner 👋' })).toBeVisible()

		await owner.page.getByRole('button', { name: 'Menu ▾' }).click()
		await owner.page.getByRole('link', { name: 'Platform' }).click()
		await owner.page.getByRole('link', { name: 'Organisers', exact: true }).click()
		await owner.page.getByLabel('Invite an organiser by email').fill(HOST.email)
		await owner.page.getByRole('button', { name: 'Send invite' }).click()
		await expect(owner.page.getByText('Invite sent.')).toBeVisible()

		const host = await person(HOST.name, HOST.email)
		await host.open(await inbox.link(HOST.email, /^\/o\//))
		await expect(host.page.getByRole('heading', { name: 'Become an organiser 🎄' })).toBeVisible()
		await host.page.getByRole('link', { name: 'Log in or sign up to accept' }).click()
		await host.logIn()
		await host.page.getByRole('button', { name: 'Become an organiser' }).click()
		await expect(host.page.getByRole('link', { name: 'Create a party' })).toBeVisible()

		await host.page.context().storageState({ path: HOST_STATE })
		if (problems.length) throw new Error(`Making the test accounts went wrong:\n${problems.join('\n')}`)
	} catch (error) {
		throw new Error(`The end-to-end tests couldn't make their accounts: ${(error as Error).message}`, {
			cause: error,
		})
	} finally {
		await browser.close()
	}
}
