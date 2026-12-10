// Tests run inside workerd with a real local D1 (see docs/testing.md).
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-pool-workers'
import { defineConfig } from 'vitest/config'

export default defineConfig(async () => {
  const migrations = await readD1Migrations('./migrations')
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: {
          // @cloudflare/vitest-pool-workers is deprecated and frozen on a workerd that supports dates
          // only up to 2026-08-22, older than wrangler.jsonc's. Remove this once we move to its
          // successor, @cloudflare/vitest-plugin.
          compatibilityDate: '2026-08-22',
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
    test: { setupFiles: ['./tests/apply-migrations.ts'] },
  }
})
