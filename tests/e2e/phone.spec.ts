// On a phone-sized screen: nothing wider than the screen, and the menus open on it.
import { createParty, expect, test, unique } from './fixtures'

test.use({ viewport: { width: 375, height: 740 }, isMobile: false })

/** True when the page doesn't scroll sideways. */
const fits = (page: import('@playwright/test').Page) =>
	page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

test('the pages fit the screen, and the menus open inside it', async ({ host, newPerson }) => {
	const { page } = host
	const visitor = await newPerson('Visitor')
	await visitor.page.goto('/login')
	expect(await fits(visitor.page), '/login').toBe(true)

	expect(await fits(page), '/').toBe(true)
	const path = await createParty(host, unique('A party with quite a long name for a small screen'))
	expect(await fits(page), 'the party page').toBe(true)

	for (const [button, item] of [
		['Menu ▾', page.getByRole('link', { name: 'Your account' })],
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
