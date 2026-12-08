/// <reference types="@cloudflare/vitest-pool-workers/types" />

declare namespace Cloudflare {
  interface Env {
    /** Read from ./migrations by vitest.config.ts; applied by tests/apply-migrations.ts. */
    TEST_MIGRATIONS: import('cloudflare:test').D1Migration[]
  }
}
