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
// Tests run inside workerd with a real local D1 (see docs/testing.md).
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig(async () => {
	const migrations = await readD1Migrations('./migrations')
	return {
		plugins: [
			cloudflareTest({
				wrangler: { configPath: './wrangler.jsonc' },
				miniflare: {
					// Fixed test values, so tests never depend on (or leak) a developer's .env.
					bindings: {
						TEST_MIGRATIONS: migrations,
						BETTER_AUTH_URL: 'http://localhost:8787',
						BETTER_AUTH_SECRET: 'test-better-auth-secret-at-least-32-chars',
						COOKIE_SECRET: 'test-cookie-secret',
						GOOGLE_CLIENT_ID: 'test-google-client-id',
						GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
						PLATFORM_OWNER_EMAIL: 'owner@example.test',
						EMAIL_TRANSPORT: 'console', // never send real email from tests
						// Siteverify is faked in tests (fakeSiteverify in tests/fixtures.ts), so these are never sent.
						TURNSTILE_SITE_KEY: 'test-turnstile-site-key',
						TURNSTILE_SECRET: 'test-turnstile-secret',
					},
					// Every test request comes from the same "IP", so wrangler.jsonc's limits would trip across
					// tests. rate-limit.test.ts checks the limits themselves with stand-in limiters.
					ratelimits: {
						AUTH_IP_LIMITER: { namespace_id: '5201', simple: { limit: 100_000, period: 60 } },
						LOGIN_EMAIL_LIMITER: { namespace_id: '5202', simple: { limit: 100_000, period: 60 } },
						INVITE_LIMITER: { namespace_id: '5203', simple: { limit: 100_000, period: 60 } },
					},
				},
			}),
		],
		test: {
			setupFiles: ['./tests/apply-migrations.ts'],
			// `bun test`'s stand-in, which runs this suite (bunfig.toml), and the Playwright specs
			// (`bun run test:e2e`): not Vitest's.
			exclude: [...configDefaults.exclude, 'tests/bun/**', 'tests/e2e/**'],
			// `bun run test:coverage`. Istanbul, because workerd has no V8 coverage.
			coverage: {
				provider: 'istanbul' as const,
				include: ['src/**/*.{ts,tsx}'],
				exclude: ['src/**/*.test.{ts,tsx}', 'src/infrastructure/data/auth-schema.ts'],
				reporter: ['text-summary', 'html', 'lcovonly'], // lcov.info: for Codecov, in CI
				reportsDirectory: '.wrangler/coverage',
				// The bar for each: a change that drops one below it fails the run (and CI).
				thresholds: { statements: 95, branches: 95, functions: 95, lines: 95 },
			},
		},
	}
})
