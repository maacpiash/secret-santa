# AGENTS.md

Secret Santa app on Cloudflare Workers: Hono + server-rendered `hono/jsx`, D1 via Drizzle, Better Auth. Read only the doc your task needs:

| Topic | Doc |
|---|---|
| Code layout, layer rules | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Coding conventions, adding a use case | [.agents/docs/conventions.md](.agents/docs/conventions.md) |
| Domain terms (which word to use) | [GLOSSARY.md](GLOSSARY.md) |
| Roles, party lifecycle, privacy | [docs/product-rules.md](docs/product-rules.md) |
| Tables, triggers, migrations | [docs/data-model.md](docs/data-model.md) |
| Login and sign-up | [docs/auth.md](docs/auth.md) |
| Rate limits, bots, abuse per route | [docs/abuse-protection.md](docs/abuse-protection.md) |
| Audit events, what logs may hold | [docs/logging.md](docs/logging.md) |
| Setup, env, scripts, gotchas | [docs/development.md](docs/development.md) |
| Tests | [docs/testing.md](docs/testing.md) |
| Deploying | [docs/deployment.md](docs/deployment.md) |
| What's next, open questions | [docs/roadmap.md](docs/roadmap.md) |
| Why things are as they are (check before changing a design) | [docs/decisions/](docs/decisions/index.md) |

## Before you finish

`bun run typecheck && bun run lint && bun run test` must pass (lint fails on warnings too). Bun installs packages, type-checks and lints; the code runs on workerd, so no `Bun.*` APIs.

## Hard rules (ask before breaking any)

1. Features never import from each other; only `src/index.tsx` wires them in (`bun run lint` checks this).
2. Nobody sees a pairing but their own: pages, emails and logs show only the assignment where `giver_id` is the current user. Only `application/drop-out.ts` reads other assignments, to repair the loop after someone leaves.
3. Never edit an applied migration, or the generated `auth-schema.ts`.
4. Create `auth`/`db` per request (the `services` middleware), never at module level.
5. No secret values in `wrangler.jsonc`; never commit `.env`.
6. Store link tokens hashed (`sha256Hex`) and emails lowercased (`normalizeEmail`).
7. Keep the sign-up gate in Better Auth's hook and the disabled auth paths.
8. Join, lock and draw use guarded SQL or `db.batch()`, never check-then-write.
