# Decisions

Why things are the way they are. Read before changing any of these; add an entry when you make a decision worth remembering. Newest at the bottom.

| # | Decision | Why | Rejected alternatives |
|---|---|---|---|
| 1 | **Email + code/magic link + Google**, not Facebook Login | Meta's Messenger API can't message people who haven't messaged a Page first, and Login IDs can't be used for messaging. Tester-role allowlisting needs every friend to accept an invite in Facebook settings. | Facebook Login + Messenger bot |
| 2 | **Own subdomain** `santa.ahadchowdhury.com`, not `pia.sh/santa` | Paths aren't a security boundary: everything on `pia.sh` shares one origin (cookies, storage, XSS). A subdomain gets its own origin, `__Host-` cookies and simpler config. `pia.sh/santa` is just a redirect. | Path-based app on the shortener's domain |
| 3 | **6-digit code for sign-up, tied to the browser** | A link lets whoever receives a mistyped email in with one click. A code only works in the browser that asked for it (signed `code_for` cookie). | Magic link for sign-up |
| 4 | **Magic link for later logins**, via a POST "Continue" page | Fewer steps for returning users; the POST page stops email scanners from using up single-use links. | Codes for every login (still a valid alternative) |
| 5 | **Better Auth**, with our routes in front of the code flow | Gets us sessions, Google, account linking and hashed tokens; the only custom need (browser binding) is a thin wrapper. Better Auth's own endpoints for those flows are disabled. | Hand-rolled auth on Hono primitives |
| 6 | **Sign-up gate in Better Auth's `user.create.before` hook** | The only place every sign-up path (including Google callbacks) passes through. | Checking only in our routes (misses Google) |
| 7 | **Accounts are global; access comes from party membership** | One person can be in many parties; the lock rule belongs where people join a party, not at sign-up. Sign-up is still gated to avoid orphan accounts. | Per-party accounts |
| 8 | **One platform owner** (`user.role = 'admin'`) via `PLATFORM_OWNER_EMAIL`, enforced by a partial unique index | Simple bootstrap without manual SQL; works the same in every environment; the database guarantees "one". | Any sign-up without an invite becomes admin; manual SQL promotion |
| 9 | **Platform role and party role are separate** (`user.role` vs `party_members.role`) | Multi-tenancy later is a policy change, not a schema change. Several owners per party (co-hosts). | Single global "admin" concept |
| 10 | **No screen shows all pairings**, not even to owners or the platform owner | A co-host who's playing can't spoil it; nobody has to remember not to look. | Owner view of all pairings |
| 11 | **Database triggers as a backstop** for lock/owner/draw rules; guarded SQL statements for state changes | Rules hold even if a service has a bug or two requests race. | App-only checks; Durable Objects for serialisation |
| 12 | **D1 + guarded statements, no Durable Objects yet** | SQLite applies each statement atomically and `db.batch()` is a transaction; enough at this scale. | Durable Object per party from day one |
| 13 | **Drizzle**, schema in TypeScript, migrations via `drizzle-kit`; hand-written SQL in `--custom` migrations | One source of truth for types and SQL; Better Auth's CLI generates Drizzle schema; custom migrations keep the journal's numbering consistent. | Raw SQL + hand-written types; `better-auth migrate` (doesn't work with D1) |
| 14 | **Migrations at the project root**, not in `src/` | They're deployment artefacts applied by Wrangler, never imported by the Worker (unlike EF Core migrations, which are compiled code). | `src/infrastructure/data/migrations` |
| 15 | **Flat feature folders** whose files' layer comes from their name; shared technical code in top-level `domain/`, `infrastructure/`, `presentation/` | Keeps each feature's code together while keeping layer rules. Layers-first spread every feature across three folders; per-layer subfolders inside a feature held only 1–3 files each. | Layers-first; layer subfolders inside each feature; plain vertical slices with a `shared/` folder |
| 16 | **Use cases use Drizzle directly** (no repositories); mailer/clock/tokens behind interfaces | Repositories would mostly pass calls through; the things tests must replace are behind interfaces. | Repository interfaces for every table |
| 17 | **Server-rendered `hono/jsx`**, plain forms, no client framework; plain `cloudflare-workers` template (no Vite) | Little interactivity needed; fewer moving parts. Vite can be added later if client components are needed. | SPA; `cloudflare-workers+vite` template |
| 18 | **Vitest + `@cloudflare/vitest-pool-workers`**, not `bun test` | Tests must run in workerd with real D1 bindings; Bun's runtime has neither. | `bun test` (only suitable for pure logic) |
| 19 | **`.env`** for local config, not `.dev.vars` | Familiar; Wrangler supports it. Can't mix the two. | `.dev.vars` |
| 20 | **Separate `COOKIE_SECRET`** for our signed cookies | Avoids reusing Better Auth's key for a different purpose. | Reusing `BETTER_AUTH_SECRET` |
| 21 | **Emails sent after the response** (`ctx.waitUntil`), and ineligible sign-ups get the same page | Response time and content don't reveal whether an address is allowed in. | Awaiting the send; telling people they're not on the list |
