// Runs once, before the specs: the platform owner signs up and invites the organiser who hosts
// every spec's parties, who accepts. The organiser's login is saved for the specs (HOST_STATE).
// One shared host, not one per test: the owner can send only a few invites a minute.
import { expect, HOST, HOST_STATE, test } from './fixtures'
import { PLATFORM_OWNER_EMAIL } from './server'

test('the platform owner signs up and makes the host an organiser', async ({ newPerson, inbox }) => {
	const owner = await newPerson('Pat Owner', { email: PLATFORM_OWNER_EMAIL })
	await owner.page.goto('/')
	await owner.logIn() // a new account: by code
	await expect(owner.page.getByRole('heading', { name: 'Hi Pat Owner 👋' })).toBeVisible()

	await owner.page.getByRole('button', { name: 'Menu ▾' }).click()
	await owner.page.getByRole('link', { name: 'Platform' }).click()
	await owner.page.getByRole('link', { name: 'Organisers', exact: true }).click()
	await owner.page.getByLabel('Invite an organiser by email').fill(HOST.email)
	await owner.page.getByRole('button', { name: 'Send invite' }).click()
	await expect(owner.page.getByText('Invite sent.')).toBeVisible()

	const host = await newPerson(HOST.name, { email: HOST.email })
	await host.open(await inbox.link(HOST.email, /^\/o\//))
	await expect(host.page.getByRole('heading', { name: 'Become an organiser 🎄' })).toBeVisible()
	await host.page.getByRole('link', { name: 'Log in or sign up to accept' }).click()
	await host.logIn()
	await host.page.getByRole('button', { name: 'Become an organiser' }).click()
	await expect(host.page.getByRole('link', { name: 'Create a party' })).toBeVisible()

	await host.page.context().storageState({ path: HOST_STATE })
})
