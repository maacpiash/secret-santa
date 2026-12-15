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
			const email = options.email ?? fresh(name.toLowerCase().replace(/\W+/g, '-'))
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
