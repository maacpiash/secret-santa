// What every spec gets: people, each in their own browser (context) with their own IP, and the
// inbox. Each browser is checked as it goes: anything the security policy blocks, any script error
// and any failed request fails the test. Nothing reaches the internet: Turnstile's script is
// swapped for a stand-in that "solves" the check (the fake siteverify in server.ts accepts it).
import { type Browser, type BrowserContext, test as base, expect, type Page } from '@playwright/test'
import { join } from 'node:path'
import { Inbox } from './inbox'
import { BASE_URL, E2E_DIR, turnstileToken } from './server'

/** The one organiser every spec hosts its parties as (accounts.setup.ts makes the account). */
export const HOST = { name: 'Hana Host', email: 'hana-host@example.test' }
export const HOST_STATE = join(E2E_DIR, 'host.json')

/** A fresh address, so tests never share accounts (or per-address limits). */
export const fresh = (label: string) => `${label}-${crypto.randomUUID().slice(0, 8)}@example.test`

/** A name no other test (or other browser) is using, for things like party names. */
export const unique = (name: string) => `${name} ${crypto.randomUUID().slice(0, 6)}`

const TURNSTILE_SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js'
// What the real widget leaves behind once solved: a hidden field in its form.
const TURNSTILE_STAND_IN = `for (const widget of document.querySelectorAll('.cf-turnstile')) {
  const field = document.createElement('input')
  field.type = 'hidden'
  field.name = 'cf-turnstile-response'
  field.value = '${turnstileToken('ACTION', 'NONCE')}'
    .replace('ACTION', widget.dataset.action).replace('NONCE', String(Math.random()).slice(2))
  widget.append(field)
}`

/** Problems we know about and haven't fixed yet: each one says why it's here. Keep this short. */
const KNOWN_ISSUES: RegExp[] = []

export class Person {
	constructor(
		readonly name: string,
		readonly email: string,
		readonly page: Page,
		private readonly inbox: Inbox
	) {}

	/** On the login page: logs in by email, with a code (a new account) or the emailed link. */
	async logIn() {
		const { page } = this
		await expect(page.getByRole('heading', { name: 'Secret Santa 🎅' })).toBeVisible()
		await page.getByLabel('Email').fill(this.email)
		// As a person would, wait for the bot check to finish before pressing Continue.
		await expect(page.locator('input[name="cf-turnstile-response"]')).toHaveCount(1)
		await page.getByRole('button', { name: 'Continue', exact: true }).click()
		await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()
		if (await page.getByLabel('Code').isVisible()) {
			await page.getByLabel('Code').fill(await this.inbox.code(this.email))
			await page.getByLabel('Your name').fill(this.name)
		} else {
			await page.goto(await this.inbox.link(this.email, /^\/auth\/continue$/))
		}
		await page.getByRole('button', { name: 'Continue', exact: true }).click()
		await expect(page.getByRole('banner')).toContainText(`Logged in as ${this.name}`)
	}

	/** Opens a link from an email, as clicking it would. */
	async open(link: string) {
		await this.page.goto(link)
	}
}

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

let lastIp = 0
async function newBrowser(browser: Browser, problems: string[], storageState?: string) {
	// Each person gets their own IP (Cloudflare sets cf-connecting-ip; wrangler dev takes the
	// browser's), so the per-IP login limit counts them separately, as it would in real life.
	lastIp++
	const context = await browser.newContext({
		baseURL: BASE_URL,
		storageState,
		extraHTTPHeaders: {
			'cf-connecting-ip': `10.${process.pid % 250}.${Math.floor(lastIp / 250)}.${lastIp % 250}`,
		},
	})

	// Nothing leaves this machine, except that Turnstile's script is answered with the stand-in.
	await context.route(
		(url) => url.origin !== BASE_URL,
		(route) => route.abort()
	)
	await context.route(TURNSTILE_SCRIPT, (route) =>
		route.fulfill({ contentType: 'text/javascript', body: TURNSTILE_STAND_IN })
	)

	const report = (what: string) => KNOWN_ISSUES.some((known) => known.test(what)) || problems.push(what)
	await context.exposeBinding('__reportViolation', (_, what: string) => report(what))
	await context.addInitScript(() => {
		document.addEventListener('securitypolicyviolation', (e) => {
			const report = (window as unknown as { __reportViolation: (what: string) => void }).__reportViolation
			report(
				`${location.pathname}: the security policy blocked ${e.blockedURI || 'inline'} (${e.violatedDirective})`
			)
		})
	})
	context.on('weberror', (error) => report(`script error: ${error.error().message}`))
	context.on('console', (message) => {
		// A page answered with an error status (a 404 a test expects, say) is logged too: requests are
		// checked below instead.
		if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
			report(`console error on ${new URL(message.page()?.url() ?? BASE_URL).pathname}: ${message.text()}`)
		}
	})
	context.on('requestfailed', (request) => {
		const error = request.failure()?.errorText ?? ''
		// The browser cancelling a request because the page moved on (a test is quicker than a person).
		if (/^(net::ERR_ABORTED|NS_BINDING_ABORTED|cancelled)$/i.test(error)) return
		report(`request failed: ${request.url()} (${error})`)
	})
	context.on('response', (response) => {
		if (response.status() >= 400 && response.request().resourceType() !== 'document') {
			report(`${response.status()} for ${response.url()}`)
		}
	})
	return context
}

/** The host creates a party with just a name, and is left on its page. Returns the page's path. */
export async function createParty(host: Person, name: string): Promise<string> {
	await host.page.goto('/parties/new')
	await host.page.getByLabel('Party name', { exact: true }).fill(name)
	await host.page.getByRole('button', { name: 'Create party' }).click()
	await expect(host.page.getByRole('heading', { level: 1, name })).toBeVisible()
	return new URL(host.page.url()).pathname
}
