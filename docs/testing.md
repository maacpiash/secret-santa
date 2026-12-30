# Testing

## Approach

- **Runner:** Vitest **4.x** with `@cloudflare/vitest-plugin`, so tests run **inside workerd** with a real local D1, the same runtime and compatibility date (`wrangler.jsonc`) as production.
- **Run:** `bun run test` (Bun only launches the script; Vitest runs under Node and the tests under workerd). `bun test` works too: Bun can't run these tests itself (no workerd), so `bunfig.toml` points it at `tests/bun/vitest.test.js`, which runs the same suite and passes or fails with it.
- **Coverage:** `bun run test:coverage` runs the same suite with Istanbul (workerd has no V8 coverage), prints a summary and writes an HTML report to `.wrangler/coverage/index.html`. It covers `src/`, except tests and the generated `auth-schema.ts`. It fails if statements, branches, functions or lines drop below 95% (`thresholds` in `vitest.config.ts`): new code comes with tests for its error paths too, as people reach them (HTTP, not internal setters). CI runs it in place of `bun run test`, keeps the report as the `coverage-report` artifact for 7 days, and uploads `lcov.info` to [Codecov](https://app.codecov.io/gh/maacpiash/secret-santa) for the README's badge (the `CODECOV_TOKEN` repository secret; a failed upload doesn't fail CI).
- **Location:** next to the file under test: `features/draw/shuffle.test.ts`, `features/draw/lock-party.test.ts`.
- **Flows** (`tests/flows/`): whole stories across features, as people use the app: everything through HTTP, each person a `Browser` (own cookies, follows redirects, checks every page's CSP and that strict pages have no script) and emails read from an `Inbox` (what the console mailer prints). Only the starting point comes from fixtures (an organiser's account). Example: `party-lifecycle.test.ts`.
- **End-to-end** (`tests/e2e/`, Playwright): real browsers (Chromium, Firefox, WebKit) against the app under `wrangler dev`. See [below](#end-to-end-tests).
- **Database:** `vitest.config.ts` reads `migrations/` (`readD1Migrations`) into a `TEST_MIGRATIONS` binding; `tests/apply-migrations.ts` applies them before each test file (`applyD1Migrations` from `cloudflare:test`).
- **Fixtures:** `tests/fixtures.ts` seeds users, parties and members with fresh ids, so tests never depend on each other.
- **Bindings:** fixed test values in `vitest.config.ts` override `.env`, so tests don't depend on a developer's secrets.
- **Email:** inject a capturing `Mailer` instead of `consoleMailer` and read codes and links from it.
- **HTTP:** `exports.default.fetch(new Request(...))` from `cloudflare:workers` (see `features/membership/routes.test.ts`). Use `http://localhost:8787` URLs so cookies get their plain local names.

## What to test, by layer

| Layer | Test style | Examples |
|---|---|---|
| Pure rules (`domain/`, noun-named feature files) | Plain unit tests, no setup | Shuffle produces one loop, never self-assigns, includes everyone exactly once |
| Use cases | Against local D1 with migrations | `lockParty` refuses with pending members; two concurrent locks → exactly one succeeds |
| Database rules | SQL against local D1 | Each trigger and `CHECK` accepts the valid case and rejects the invalid one |
| Routes | The app's `fetch` with cookies | One route's answers, CSRF, redirects |
| Flows | `tests/flows/browser.ts` | Set up, invite, join, draw, reveal; leaving after the draw; deleting the party |
| End-to-end | Playwright, `tests/e2e/fixtures.ts` | The same story through the real forms; popover menus and confirmations; the reveal note in Trix; a phone-sized screen; accessibility |

## End-to-end tests

`bun run test:e2e` (Playwright, which runs on Node). Once per machine, and after upgrading `@playwright/test`: `bunx playwright install chromium firefox webkit`. Add Playwright options straight after the script: `bun run test:e2e --project=firefox`, `bun run test:e2e party.spec`, `--headed` (watch it), `--ui`. To follow a run by eye: `SLOWMO=1000 bun run test:e2e --headed --workers=1` (one test at a time, waiting for 1s before each browser action). A failed test keeps a trace: `bunx playwright show-trace .wrangler/e2e/results/<test>/trace.zip`; the HTML report is in `.wrangler/e2e/report/`.

- **Server** (`server.ts`, Playwright's global setup, once per run and once per `--ui` window): wipes `.wrangler/e2e/`, migrates a fresh local D1 there, and starts `wrangler dev` on **port 8788** with fixed test values (not `.env`) and `BETTER_AUTH_URL=http://localhost:8788`. Port 8787 and `.wrangler/state` stay yours, so `bun run dev` can keep running. If 8788 is taken, the run stops and says so.
- **Turnstile:** each browser gets a stand-in for Turnstile's script that fills in the hidden field, and the Worker checks it against a fake siteverify on localhost (`TURNSTILE_SITEVERIFY_URL`, see [Test in real browsers with Playwright](decisions/028-test-in-real-browsers-with-playwright.md)). Nothing else may leave the machine: any other outside request is blocked and fails the test.
- **Email:** read from what the console mailer prints in `.wrangler/e2e/wrangler.log` (`inbox.ts`). Each email is read once per test.
- **People:** `newPerson('Ann')` is someone new in a browser of their own, with their own IP (`cf-connecting-ip`), so per-IP login limits count them separately. `host` is the one organiser every spec hosts as, made once per run by the global setup (`accounts.ts`: the platform owner signs up and invites them). It's the global setup, not a setup project, because a `--ui` window skips setup projects that aren't ticked. Specs share it, so a spec must never log the host out; name parties with `unique()`.
- **Every page is checked:** anything the security policy blocks, script errors and failed requests fail the test (`fixtures.ts`). Known, unfixed issues are listed in `KNOWN_ISSUES` there, each with its reason.
- **Selectors** are what a person sees: roles, labels and text (`getByRole`, `getByLabel`), not classes, except the reveal card's `.recipient`. A hidden element (the stand-in links for browsers without popovers) needs `includeHidden: true`.
- **Not part of `bun run test`**: Vitest excludes `tests/e2e/`, which has its own `tsconfig.json` (Node and DOM types); `bun run typecheck` checks both.

## Cases that must stay covered

These were verified while building (with throwaway scripts outside the repo) and should be ported to Vitest first.

### Data model (51 checks)

- Second `admin` rejected.
- `swap_date`: valid ISO date accepted; `2026-13-01` and `20/12/2026` rejected. Negative budget rejected.
- Pending owner rejected (`CHECK`); bad `source` rejected.
- Demoting the last owner → `last_owner`; promoting a co-host first makes it allowed.
- Lock blocked while anyone is pending (0 rows); lock succeeds once they're removed; a second lock is a no-op.
- After lock: joining → `party_not_open`; approving or changing `participates` → `party_not_open`; promoting a co-host still allowed.
- Assignments: self → `CHECK`; removed member or non-member as giver/recipient → `invalid_assignment`; before lock → `invalid_assignment`; same giver twice → `UNIQUE`; after the draw → `invalid_assignment`; editing → `assignments_immutable`.
- Invites: duplicate open invite rejected; uppercase email rejected; party invite without role rejected; organiser invite with a party rejected; re-invite allowed after revoking.
- Deleting a party cascades to members, invites and assignments with no errors.

### Auth (19 Better Auth checks + 29 HTTP checks)

- Platform owner signs up → `admin`, email lowercased; different capitalisation logs into the same account.
- A sign-up request sending `role: 'admin'` → still `user`.
- Code: 3 wrong attempts cancel it; codes and magic-link tokens are stored hashed; the code email contains no link.
- Stranger without a join cookie: same "enter code" page, no email sent, guessed code fails, no account.
- Friend with a share-link join cookie: gets a code, signs up as `user` with their name.
- Code entered in a different browser (no `code_for` cookie) → refused.
- Join cookie removed between requesting and entering the code → the sign-up hook refuses.
- Party locked → the share link no longer gets anyone a code.
- Existing user → magic link; `GET /auth/continue` doesn't log in; `POST` does; the link works once; Better Auth's `GET /api/auth/magic-link/verify` → 404.
- Magic link for an unknown email creates no account.
- `POST /login` → `303` to `/login/sent` (magic link) or `/login/code` (code); reloading either sends no email and counts nothing. `/login/code` without the `code_for` cookie → back to the login form, saying why.
- Malformed or wrong code → `303` back to `/login/code?error=…`; reloading it doesn't spend another try.
- `POST /auth/google` → `303` to `accounts.google.com` with `prompt=select_account` and an OAuth state cookie.
- `/login?next=//evil.com` while logged in → redirects to `/`.
- Cross-origin form POST → 403.
- Logout ends the session.

### Share link

- Making a link → `303` to the party page, which shows it once (`Cache-Control: no-store`); reloading shows no link and makes no new one. The link never appears in a URL, and isn't shown on another party, to a guest, or once it's turned off.

## Concurrency tests worth writing

D1 serialises writes, but our guarded statements are what make the rules hold. Fire two requests at once and assert exactly one wins:

- Two owners lock at the same time. ✅ (`lock-party.test.ts`)
- Join through the share link while an owner locks. ✅ (`join-via-link.test.ts`)
- Two owners run the draw at the same time. ✅ (`run-draw.test.ts`, and an unlock racing the draw)
- Two people dropping out of a drawn party at once, and a removal racing the guest leaving. ✅ (`membership/after-draw.test.ts`)

The draw's database rules (0004, 0006) are tested in `infrastructure/data/draw-triggers.test.ts` and `features/draw/exclusions.test.ts`.
