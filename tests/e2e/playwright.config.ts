// End-to-end tests: real browsers against the app under `wrangler dev` (server.ts starts it on its
// own port, with its own database). Run with `bun run test:e2e`. See docs/testing.md.
import { defineConfig, devices } from '@playwright/test'
import { BASE_URL } from './server'

export default defineConfig({
	testDir: '.',
	outputDir: '../../.wrangler/e2e/results',
	globalSetup: './server.ts',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: 0,
	reporter: [['list'], ['html', { outputFolder: '../../.wrangler/e2e/report', open: 'never' }]],
	use: { baseURL: BASE_URL, trace: 'retain-on-failure' },
	projects: [
		// Makes the accounts every spec uses (accounts.setup.ts), in one browser, once.
		{ name: 'accounts', testMatch: /accounts\.setup\.ts/, use: { ...devices['Desktop Chrome'] } },
		{ name: 'chromium', use: { ...devices['Desktop Chrome'] }, dependencies: ['accounts'] },
		{
			name: 'firefox',
			use: {
				...devices['Desktop Firefox'],
				// Firefox asks every page for /favicon.ico on its own; there's none, and the strict policy
				// (`default-src 'none'`) blocks the request, which the page checks would report on every
				// page. Serving one doesn't help: the policy blocks it before it's sent. So this browser
				// doesn't ask. Real Firefox users still get the console message: it does no harm.
				launchOptions: { firefoxUserPrefs: { 'browser.chrome.site_icons': false } },
			},
			dependencies: ['accounts'],
		},
		{ name: 'webkit', use: { ...devices['Desktop Safari'] }, dependencies: ['accounts'] },
	],
})
