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
// End-to-end tests: real browsers against the app under `wrangler dev` (server.ts starts it on its
// own port, with its own database). Run with `bun run test:e2e`. See docs/testing.md.
import { defineConfig, devices } from '@playwright/test'
import { BASE_URL } from './env'

/**
 * SLOWMO=400 waits that many milliseconds before each browser action (a click, a fill, a page
 * load), to follow a run by eye with --headed --workers=1: 400 is about a tenth of the speed.
 * Tests get longer to finish, to match.
 */
const slowMo = Number(process.env.SLOWMO) || 0

export default defineConfig({
	testDir: '.',
	outputDir: '../../.wrangler/e2e/results',
	globalSetup: './server.ts',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: 0,
	timeout: slowMo ? 30 * 60_000 : 30_000,
	reporter: [['list'], ['html', { outputFolder: '../../.wrangler/e2e/report', open: 'never' }]],
	use: { baseURL: BASE_URL, trace: 'retain-on-failure', launchOptions: { slowMo } },
	// The global setup also makes the accounts every spec uses (accounts.ts).
	projects: [
		// With `--ui` and no --project, only the first project is ticked.
		{ name: 'chromium', use: { ...devices['Desktop Chrome'] } },
		{
			name: 'firefox',
			use: {
				...devices['Desktop Firefox'],
				// Firefox asks every page for /favicon.ico on its own; there's none, and the strict policy
				// (`default-src 'none'`) blocks the request, which the page checks would report on every
				// page. Serving one doesn't help: the policy blocks it before it's sent. So this browser
				// doesn't ask. Real Firefox users still get the console message: it does no harm.
				// (A project's launchOptions replace the shared ones, so slowMo is repeated here.)
				launchOptions: { slowMo, firefoxUserPrefs: { 'browser.chrome.site_icons': false } },
			},
		},
		{ name: 'webkit', use: { ...devices['Desktop Safari'] } },
	],
})
