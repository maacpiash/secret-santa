// Verification journeys (see SKILL.md): ad-hoc Playwright specs in .wrangler/verify/journeys/, run
// against a fresh app started by the end-to-end tests' own global setup (tests/e2e/server.ts):
// `wrangler dev` on port 8788, its own D1 in .wrangler/e2e/, console email, a fake siteverify.
// Run through scripts/run.sh, which names the run and lets scripts/cleanup.sh stop it.
import { defineConfig, devices } from '@playwright/test'
import { BASE_URL } from '../../../tests/e2e/env'

process.env.VERIFY_RUN ??= new Date().toISOString().replaceAll(/[:.]/g, '-')
/** SLOWMO=400: wait that many milliseconds before each browser action, to follow a --headed run by eye. */
const slowMo = Number(process.env.SLOWMO) || 0

export default defineConfig({
	testDir: '../../../.wrangler/verify/journeys',
	outputDir: '../../../.wrangler/verify/results',
	globalSetup: '../../../tests/e2e/server.ts',
	timeout: slowMo ? 30 * 60_000 : 60_000,
	retries: 0,
	workers: 1,
	reporter: [['list']],
	use: { baseURL: BASE_URL, trace: 'retain-on-failure', launchOptions: { slowMo } },
	projects: [
		{ name: 'chromium', use: { ...devices['Desktop Chrome'] } },
		{ name: 'firefox', use: { ...devices['Desktop Firefox'] } },
		{ name: 'webkit', use: { ...devices['Desktop Safari'] } },
	],
})
