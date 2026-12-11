# Testing

## Approach

- **Runner:** Vitest **4.x** with `@cloudflare/vitest-plugin`, so tests run **inside workerd** with a real local D1, the same runtime and compatibility date (`wrangler.jsonc`) as production.
- **Run:** `bun run test` (Bun only launches the script; Vitest runs under Node and the tests under workerd). `bun test` works too: Bun can't run these tests itself (no workerd), so `bunfig.toml` points it at `tests/bun/vitest.test.js`, which runs the same suite and passes or fails with it.
- **Location:** next to the file under test: `features/draw/shuffle.test.ts`, `features/draw/lock-party.test.ts`.
- **Flows** (`tests/flows/`): whole stories across features, as people use the app: everything through HTTP, each person a `Browser` (own cookies, follows redirects, checks every page's CSP and that strict pages have no script) and emails read from an `Inbox` (what the console mailer prints). Only the starting point comes from fixtures (an organiser's account). Example: `party-lifecycle.test.ts`.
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
- Invites: duplicate live invite rejected; uppercase email rejected; party invite without role rejected; organiser invite with a party rejected; re-invite allowed after revoking.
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
- `POST /auth/google` → `303` to `accounts.google.com` with `prompt=select_account` and an OAuth state cookie.
- `/login?next=//evil.com` while logged in → redirects to `/`.
- Cross-origin form POST → 403.
- Logout ends the session.

## Concurrency tests worth writing

D1 serialises writes, but our guarded statements are what make the rules hold. Fire two requests at once and assert exactly one wins:

- Two owners lock at the same time. ✅ (`lock-party.test.ts`)
- Join through the share link while an owner locks. ✅ (`join-via-link.test.ts`)
- Two owners run the draw at the same time. ✅ (`run-draw.test.ts`, and an unlock racing the draw)
- Two people dropping out of a drawn party at once, and a removal racing the guest leaving. ✅ (`membership/after-draw.test.ts`)

The draw's database rules (0004, 0006) are tested in `infrastructure/data/draw-triggers.test.ts` and `features/draw/exclusions.test.ts`.
