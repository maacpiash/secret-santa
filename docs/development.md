# Development

## Prerequisites

- Bun 1.5 or later: package manager, script runner, type checker (`bun check`) and linter (`bun lint`), which older versions lack
- A Cloudflare account with Wrangler logged in (`bunx wrangler login`) for anything remote
- A Google OAuth client (only needed to test Google sign-in)
- Node, for the end-to-end tests (Playwright runs on Node), and its browsers: `bunx playwright install chromium firefox webkit`

## First-time setup

```sh
bun install
cp .env.example .env          # fill in values (below)
bunx auth secret              # paste into BETTER_AUTH_SECRET
openssl rand -base64 32       # paste into COOKIE_SECRET
bun run cf-typegen
bun run db:migrate:local
bun run dev
```

Open http://localhost:8787/login and enter the `PLATFORM_OWNER_EMAIL` address. The code appears in the terminal.

## Configuration

Non-secret values are `vars` in `wrangler.jsonc` (committed). Secrets are listed by name in `secrets.required` and set with `wrangler secret put` in production. Locally, everything comes from `.env` (not committed), which overrides `vars`.

| Name | Kind | Local value | Purpose |
|---|---|---|---|
| `BETTER_AUTH_URL` | var | `http://localhost:8787` | Base URL for links, cookies, OAuth callbacks |
| `PLATFORM_OWNER_EMAIL` | var | your email | The one account that becomes `admin` |
| `BETTER_AUTH_SECRET` | secret | `bunx auth secret` | Better Auth signing/encryption |
| `COOKIE_SECRET` | secret | `openssl rand -base64 32` | Signs our own cookies |
| `GOOGLE_CLIENT_ID` | secret | from Google Cloud | Google sign-in |
| `GOOGLE_CLIENT_SECRET` | secret | from Google Cloud | Google sign-in |
| `EMAIL_TRANSPORT` | var | `console` | `console` prints emails (codes, links) to the terminal; production: `cloudflare` |
| `TURNSTILE_SITEVERIFY_URL` | var | (leave unset) | Empty: the login check asks Cloudflare. Only the end-to-end tests set it, to a fake on localhost; any other value is ignored |
| `EMAIL_FROM`, `EMAIL_FROM_NAME` | var | (from `wrangler.jsonc`) | Sender of account emails; its domain is also where party addresses live, and its local part is reserved |
| `DB` | D1 binding | local SQLite in `.wrangler/` | Database |
| `EMAIL` | `send_email` binding | simulated | Cloudflare Email Sending |

We use `.env`, not `.dev.vars`. Wrangler reads one or the other, never both. If a `.dev.vars` file exists, `.env` is ignored.

After changing `wrangler.jsonc` (bindings, vars, secrets, compatibility date/flags), run `bun run cf-typegen` and commit `worker-configuration.d.ts`.

## `package.json` scripts

The docs assume these exist:

```json
"scripts": {
  "dev": "wrangler dev",
  "deploy": "wrangler deploy --minify",
  "cf-typegen": "wrangler types --env-interface CloudflareBindings",
  "typecheck": "bun check && bun check -p tests/e2e",
  "lint": "bun lint --max-warnings=0",
  "test": "vitest",
  "test:coverage": "vitest run --coverage",
  "test:e2e": "playwright test -c tests/e2e",
  "auth:generate": "auth generate --config scripts/auth-cli.ts --adapter drizzle --dialect sqlite --output src/infrastructure/data/auth-schema.ts --yes",
  "db:generate": "drizzle-kit generate",
  "db:migrate:local": "wrangler d1 migrations apply santa --local",
  "db:migrate:remote": "wrangler d1 migrations apply santa --remote",
  "postinstall": "bun scripts/vendor-trix.ts",
  "vendor:trix": "bun scripts/vendor-trix.ts",
  "link:skills": "bun scripts/link-skills.ts",
  "notices": "bun scripts/third-party-notices.ts"
}
```

After adding, removing or upgrading a dependency, run `bun run notices` to rewrite `THIRD-PARTY-NOTICES.md` (the licences of the packages the Worker bundles, and Trix), and commit it with the change.

## Everyday commands

| Task | Command |
|---|---|
| Run locally | `bun run dev` |
| Type-check | `bun run typecheck` |
| Lint | `bun run lint` (`bun lint --fix` fixes what it can; the rules are in `bunfig.toml`) |
| Tests | `bun run test` |
| Test coverage | `bun run test:coverage` (open `.wrangler/coverage/index.html`) |
| End-to-end tests (real browsers, port 8788) | `bun run test:e2e` |
| Query local DB | `bunx wrangler d1 execute santa --local --command "select email, role from user"` |
| Reset local DB | Delete `.wrangler/state`, then `bun run db:migrate:local` |
| Try the draw without the app | `bun scripts/try-draw.ts Ann Bob Cat Dan --not Ann:Bob [--leave Cat]` (prints a loop from the real draw code; `--leave` shows the drop-out fix) |
| Schema change | See [data-model.md](data-model.md#migrations-workflow) |
| Update Trix (the message editor) | Change its exact version in `package.json`, then `bun install`: it copies the new one into `public/vendor/trix/` (not in git). `scripts/vendor-trix.test.ts` fails if the copy doesn't match. |
| Better Auth option change | `bun run auth:generate`, then `bunx drizzle-kit generate --name=<name>` |

Local resources only: when Wrangler asks whether to connect to remote resources for local dev, answer **No**.

## Testing the login flows by hand

- **Platform owner:** `/login` with `PLATFORM_OWNER_EMAIL` → code in terminal → enter code + name.
- **Existing account:** `/login` again with the same email → magic link in terminal → open it → **Continue**.
- **Friend sign-up:** open a share link (`/p/…`) or an invite link (`/i/…`, or `/o/…` for an organiser) first: it sets the join cookie, then `/login` with the invited address sends a code.
- **Google:** needs the **dev** OAuth client's `GOOGLE_CLIENT_ID`/`SECRET` in `.env` (its only redirect URI is `http://localhost:8787/api/auth/callback/google`), never production's.
- **Turnstile:** the email form needs `TURNSTILE_SECRET` in `.env` (the production widget, which lists `localhost`). Open the app at `http://localhost:8787`, not `127.0.0.1`: tokens must come from `BETTER_AUTH_URL`'s hostname. Cloudflare's test keys don't work here, because their answers have no `action` and the hostname `example.com`. (The end-to-end tests use a fake siteverify instead: see [testing.md](testing.md#end-to-end-tests).)

## Gotchas

- **Bun is not the runtime.** Code in `src/` runs on workerd. No `Bun.*`, no `bun:sqlite`. Node built-ins only via `nodejs_compat`, and only when necessary; only the `nodejs_als` flag is on (AsyncLocalStorage, for `contextStorage()`).
- **`env` only exists inside a request.** Never create the Better Auth instance or Drizzle client at module level; the `services` middleware does it per request.
- **Types come from `wrangler types`.** Don't install `@cloudflare/workers-types` and don't add `"DOM"` to `lib`. If `crypto` or `D1Database` is "not found", run `bun run cf-typegen` and check `tsconfig.json` has `"types": ["./worker-configuration.d.ts"]`.
- **Vitest 4 or 5.** `@cloudflare/vitest-plugin` supports `^4.1.0 || ^5.0.0`; we're on 4. Move to 5 on purpose, not through a bare `bun add -d vitest`.
- **Better Auth's CLI** is the `auth` package. `@better-auth/cli` is deprecated and stuck at 1.4. Keep `auth` and `better-auth` on the same version.
- **`auth generate` needs** `--adapter drizzle --dialect sqlite`, so it can generate without a database connection (D1 only exists inside a request).
- **SQLite `CHECK` with `NULL` passes.** See [data-model.md](data-model.md#sqlite-gotcha-check-and-null).
- **Triggers fire on cascading deletes.** Don't add `DELETE` triggers on child tables that would block deleting a party.
- **Hono's `csrf()`** rejects cross-origin **form** POSTs. When testing with `curl`, send `-H "Origin: http://localhost:8787"`.
- **Cookies on localhost** use plain names; on https they're `__Host-…`. Tests that set cookies by hand must use the right name for the URL.
- **Trix is served from `public/`, not bundled.** The Worker never imports it: the browser loads `public/vendor/trix/trix.umd.min.js` on the message editor page. That folder is a copy `bun install` makes from `node_modules` (`postinstall`), so git ignores it, but `wrangler deploy` still uploads it (assets skip only what `.assetsignore` lists). Without it (no `bun install` yet), the editor page falls back to its plain text box and `scripts/vendor-trix.test.ts` fails. Keep the version pinned exactly (no `^`).
- **HTMLRewriter doesn't decode entities** in text or attribute values, and builds no tree. `infrastructure/content/sanitise.ts` uses it only to split HTML into tags and text, decodes what browsers write, and builds the tree itself.
