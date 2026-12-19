---
title: Run tests in workerd with Vitest
parent: Decisions
nav_order: 10
status: accepted
date: 2026-12-19
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Run tests in workerd with Vitest

## Context and Problem Statement

The code runs on workerd (Cloudflare's runtime) with a D1 binding, and Bun is only the package manager. Most rules worth testing touch the database, and some flows span several features, emails and the Turnstile check. Which test runner should the unit, route and flow tests use?

## Decision Drivers

- Tests must run in workerd, with real D1 bindings, on production's compatibility date.
- Multi-step flows should reuse the same setup as every other test: fixtures that write to D1, the captured mailer, the faked Turnstile check.
- `bun test` and `bun run test` shouldn't disagree.

## Considered Options

- `bun test`
- `bun test` driving the Worker through Miniflare over HTTP
- Vitest with Cloudflare's workerd integration (`@cloudflare/vitest-pool-workers`, then `@cloudflare/vitest-plugin`)

## Decision Outcome

Chosen option: "Vitest with Cloudflare's workerd integration", because tests must run in workerd with real D1 bindings, and Bun's runtime has neither.

- Every test, including the multi-step flows in `tests/flows/`, runs in Vitest inside workerd.
- `bun test` is pointed (by `bunfig.toml`) at a stand-in file that runs the Vitest suite and passes or fails with it.
- Tests that need a real browser are the exception: [Test in real browsers with Playwright](028-test-in-real-browsers-with-playwright.md).

### Consequences

- Good, because tests run on the same runtime and compatibility date as production.
- Good, because flow tests reuse the fixtures, the captured mailer and the faked Turnstile check.
- Bad, because Vitest runs under Node (Bun only launches it), so there are two runtimes in play.
- Bad, because the stand-in for `bun test` is plain JavaScript, so the type checker, which has no Bun types, skips it.

### Confirmation

`bun run test` runs the suite in workerd against a fresh local D1; `vitest.config.ts` reads `wrangler.jsonc` and applies `migrations/`.

## Pros and Cons of the Options

### `bun test`

- Good, because it's fast and built into Bun.
- Bad, because it has no workerd and no D1, so it only suits pure logic: before the stand-in, it ran every test file inside Bun and every test touching the app failed.

### `bun test` driving the Worker through Miniflare over HTTP

- Good, because tests would hit the Worker as a client does.
- Bad, because it's a second copy of the test setup, with no way to capture email or fake Turnstile.

## More Information

- 8 December 2026: Vitest with `@cloudflare/vitest-pool-workers` chosen when the project was set up (`dd67e2c`, former decision 18). That pool's workerd supported compatibility dates only up to 2026-08-22, so tests pinned that date.
- 11 December 2026: integration tests were first planned with Bun's test runner; after comparing, Vitest stayed. The tests moved to `@cloudflare/vitest-plugin`, the pool's replacement, and now run on `wrangler.jsonc`'s date; `bun test` got its stand-in (`ac617a2`). Flow tests for a whole party followed (`907ae2e`).
- 12 December 2026: narrowed by [Test in real browsers with Playwright](028-test-in-real-browsers-with-playwright.md): Vitest stays for everything that doesn't need a browser.
- 19 December 2026: type-checking moved from `tsc` to `bun check` (`c639acf`), which also has no Bun types and also skips the stand-in. See [Type-check and lint with Bun](029-type-check-and-lint-with-bun.md).
- Details: [testing.md](../testing.md).
