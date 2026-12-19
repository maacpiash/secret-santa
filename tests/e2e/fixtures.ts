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
// What every spec gets: people (people.ts), each in their own browser, and the inbox. A test fails
// if any of its browsers saw a problem: something the security policy blocked, a script error or a
// failed request.
import { test as base, type BrowserContext, expect } from '@playwright/test'
import { Inbox } from './inbox'
import { fresh, HOST, HOST_STATE, newBrowser, Person } from './people'

export { createParty, HOST, type Person, unique } from './people'

type Fixtures = {
	inbox: Inbox
	/** Someone new, in a browser of their own. `email`: an address of theirs (default: a fresh one). */
	newPerson: (name: string, options?: { email?: string; storageState?: string }) => Promise<Person>
	/** The host, logged in, at their list of parties. */
	host: Person
}

export const test = base.extend<Fixtures>({
	inbox: async ({}, use) => use(new Inbox()),

	newPerson: async ({ browser, inbox }, use, testInfo) => {
		const contexts: BrowserContext[] = []
		const problems: string[] = []
		await use(async (name, options = {}) => {
			const context = await newBrowser(browser, problems, options.storageState)
			contexts.push(context)
			const email = options.email ?? fresh(name.toLowerCase().replaceAll(/\W+/g, '-'))
			return new Person(name, email, await context.newPage(), inbox)
		})
		for (const context of contexts) await context.close()
		// Only when the test itself passed: a failure already says what went wrong.
		if (testInfo.status === testInfo.expectedStatus) {
			expect(problems, 'blocked by the security policy, script errors or failed requests').toEqual([])
		}
	},

	host: async ({ newPerson }, use) => {
		const host = await newPerson(HOST.name, { email: HOST.email, storageState: HOST_STATE })
		await host.page.goto('/')
		await expect(host.page.getByRole('heading', { name: `Hi ${HOST.name} 👋` })).toBeVisible()
		await use(host)
	},
})

export { expect }
