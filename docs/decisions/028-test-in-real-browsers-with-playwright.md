---
title: Test in real browsers with Playwright
parent: Decisions
nav_order: 28
status: accepted
date: 2026-12-23
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Test in real browsers with Playwright

## Context and Problem Statement

The Vitest flows ([Run tests in workerd with Vitest](010-run-tests-in-workerd-with-vitest.md)) post forms by field name. So a renamed field, a missing button or a stray `required` breaks the real page and no test notices. Nor can they see what only a browser does: popovers, the security policy enforced, Trix, a phone-sized screen. Real browsers also load the real Turnstile widget, which the Worker checks with Cloudflare, and Cloudflare's test keys fail our hostname and action checks. How do we test the app in real browsers, without touching a developer's running app or their data, and without weakening the bot check?

## Decision Drivers

- Catch what breaks the real page: fields, buttons, scripts the policy blocks.
- Leave a developer's `bun run dev` (port 8787) and its data alone.
- The Turnstile check must not be switchable off in production.
- Nothing may leave the machine during a run.
- Login rate limits must count people as they would for real.
- Runs must work from the command line and in Playwright's UI.

## Considered Options

For scope:

- A. Only the browser-only checks
- B. The whole party story clicked through, plus the browser-only checks
- C. Every flow the Vitest tests cover, again in the browser

For where the app runs:

- Reuse the developer's port and local data (8787 and `.wrangler/state`)
- Port 8788 with its own local D1 in `.wrangler/e2e/`, fresh each run, and fixed test values instead of `.env`

For Turnstile:

- Turn it off by a flag
- Relax the hostname and action checks for test keys
- `TURNSTILE_SITEVERIFY_URL`: point the Worker at a fake siteverify, honoured only for an `http://localhost` (or loopback) URL (`siteverifyUrl`)

For hosts:

- A new organiser per test
- One organiser for every spec, made once

For browsers:

- Chromium only
- Chromium, Firefox and WebKit

## Decision Outcome

Chosen options: "B", "port 8788 with its own D1", "`TURNSTILE_SITEVERIFY_URL`", "one organiser, made once" and "Chromium, Firefox and WebKit", because:

- B (`tests/e2e/`, `bun run test:e2e`) tests the forms as people use them, and what only a browser does (popover menus and confirmations, the policy enforced, Trix, a phone-sized screen, an axe check), without repeating every Vitest case;
- a separate port and database leave a developer's app and data alone;
- in the tests the browser gets a stand-in for Turnstile's script, and the Worker asks a fake that answers like Cloudflare (single-use tokens, hostname, action); limiting it to loopback means a mistaken or malicious value in production can't turn the check off: a deployed Worker can't reach localhost, so it fails closed, and anything else falls back to Cloudflare; it's empty in `wrangler.jsonc`;
- the platform owner can send only 5 invites a minute, so one host is made once, by Playwright's global setup (`accounts.ts`);
- each person's browser sends its own `cf-connecting-ip` (Cloudflare sets it in production; `wrangler dev` takes the client's), so the per-IP login limit counts people separately;
- the three engines are where browsers differ, popovers and anchor positioning most of all.

Vitest stays for everything that doesn't need a browser.

### Consequences

- Good, because a broken form, a blocked script or a failed request fails a test, in every engine.
- Good, because `bun run dev` keeps running during a run.
- Good, because the bot check can't be turned off by configuration.
- Bad, because the specs share one host, so a spec must never log it out, and parties need unique names.
- Bad, because a run starts `wrangler dev` and three browsers, so it's slower than `bun run test` and not part of it.

### Confirmation

`bun run test:e2e` passes in all three projects; `fixtures.ts` and `people.ts` fail a test on anything the policy blocks, script errors, failed requests and any request that would leave the machine, with known issues listed in `KNOWN_ISSUES`. `infrastructure/security/turnstile.test.ts` checks that only a loopback siteverify URL is honoured.

## Pros and Cons of the Options

### A. Only the browser-only checks

- Good, because it's quick.
- Bad, because it misses the forms, the reason for the tests.

### C. Every flow again

- Bad, because it repeats the Vitest tests slowly, for little more.

### Reusing the developer's port and local data

- Bad, because it stops a developer's app and mixes test data with theirs.

### Turning Turnstile off by a flag

- Bad, because production would be one wrong variable away from no bot check.

### Relaxing the checks for test keys

- Bad, because it weakens the check in production code.

### A new organiser per test

- Bad, because it hits the platform owner's invite limit.

## More Information

- 12 December 2026: e2e testing was discussed. Scope B was chosen over A and C, along with a siteverify URL with a fake server, a second port with separate data, and all three browsers. Serving a favicon only to Firefox was asked about; the Firefox setting was used instead, since a favicon wouldn't help.
- 12 December 2026: `TURNSTILE_SITEVERIFY_URL` (`4562803`, former decision 65), Playwright and axe-core (`38af6de`), and the tests (`6880380`, former decision 66).
- 15 December 2026: making the tests work in Playwright's UI (`7608113`). A `--ui` window ticks only the first project, skips setup projects that aren't ticked, and runs the global setup once per window. So the host is now made in the global setup instead of a setup project, Chromium is the first project, and each test's inbox ignores emails sent before it started. `SLOWMO` slows each browser action, to follow a run by eye.
- 23 December 2026: the app now serves a favicon, `public/favicon.ico` (`3d52851`), and the strict policy allows images from this site (`img-src 'self'`), so Firefox loads it like any other browser. The `browser.chrome.site_icons` setting is gone.
- This narrows [Run tests in workerd with Vitest](010-run-tests-in-workerd-with-vitest.md): Vitest stays for everything that doesn't need a browser.
- Details: [testing.md](../testing.md#end-to-end-tests), [abuse-protection.md](../abuse-protection.md).
