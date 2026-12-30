# Secret Santa

[![Build and Deploy CI Status](https://img.shields.io/github/actions/workflow/status/maacpiash/secret-santa/ci.yaml?style=flat-square&logo=github&label=Check%2C%20Build%2C%20Test)](https://github.com/maacpiash/secret-santa/actions/workflows/ci.yaml)
[![Weekly SAST and Supply Chain CI Status](https://img.shields.io/github/actions/workflow/status/maacpiash/secret-santa/weekly.yaml?style=flat-square&logo=github&label=SAST%2C%20Supply%20chain)](https://github.com/maacpiash/secret-santa/actions/workflows/weekly.yaml)
[![Test coverage](https://img.shields.io/codecov/c/github/maacpiash/secret-santa?style=flat-square&logo=codecov&label=coverage)](https://app.codecov.io/gh/maacpiash/secret-santa)
[![Deployed on Cloudflare Workers](https://img.shields.io/badge/Platform-Workers-F38020?style=flat-square&logo=cloudflare)](https://santa.ahadchowdhury.com)

A small web app for running Secret Santa parties with friends. Hosts create a party, invite people by email or with a shareable link, approve who joins, lock the party and run the draw. Each guest logs in to see only their own recipient.

Live at **https://santa.ahadchowdhury.com**.

## How it works

1. **Host creates a party** (name, budget, swap date).
2. **Guests join** through an email invite or a share link posted in a group chat. They sign up with a 6-digit email code or Google.
3. **Host approves** people who joined through the share link, then **locks** the party. Nobody new can join after that.
4. **Host runs the draw.** Everyone gets an email, then logs in to see who they're buying for.

Nobody, including hosts, can see the full list of pairings in the app.

## Stack

| Concern | Choice |
|---|---|
| Runtime | Cloudflare Workers (workerd) |
| Web framework | [Hono](https://hono.dev) with server-rendered `hono/jsx` |
| Database | Cloudflare D1 (SQLite) via [Drizzle ORM](https://orm.drizzle.team) |
| Auth | [Better Auth](https://www.better-auth.com): email codes, magic links, Google |
| Tooling | Bun: packages, type-checking (`bun check`) and linting (`bun lint`); the app runs on workerd |
| Tests | Vitest 4 with `@cloudflare/vitest-plugin`; Playwright for end-to-end tests in real browsers |

## Getting started

```sh
bun install
cp .env.example .env                 # then fill in the values (see docs/development.md)
bun run cf-typegen                   # generate binding + runtime types
bun run db:migrate:local             # create the local D1 database
bun run dev                          # http://localhost:8787
```

Emails (login codes and links) are printed to the `bun run dev` terminal in local development.

To log in the first time, use the address in `PLATFORM_OWNER_EMAIL`. That account becomes the platform owner.

## Scripts

| Script | What it does |
|---|---|
| `bun run dev` | Local dev server (workerd + local D1) |
| `bun run typecheck` | `bun check` for the app and for the end-to-end tests |
| `bun run lint` | `bun lint` with the rules that need types; fails on warnings too |
| `bun run test` | Vitest (tests run inside workerd) |
| `bun run test:coverage` | The same tests, with a coverage report in `.wrangler/coverage/` |
| `bun run test:e2e` | Playwright: Chromium, Firefox and WebKit against `wrangler dev` on port 8788 |
| `bun run cf-typegen` | Regenerate `worker-configuration.d.ts` after changing `wrangler.jsonc` |
| `bun run auth:generate` | Regenerate Better Auth's tables after changing its options |
| `bun run db:generate` | Create a migration from schema changes |
| `bun run db:migrate:local` | Apply migrations to the local D1 |
| `bun run db:migrate:remote` | Apply migrations to production D1 |
| `bun run deploy` | Deploy to Cloudflare |

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md): how the code is organised and why
- [AGENTS.md](AGENTS.md): short index and hard rules for AI coding agents (`CLAUDE.md` imports it)
- [docs/](docs/): product rules, data model, auth, development, testing, deployment, roadmap and decisions
- [CONTRIBUTING.md](CONTRIBUTING.md): how to help, and the checks a change must pass
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md): how people in the project treat each other, and how to report it when they don't
- [SECURITY.md](SECURITY.md): how to report a security problem privately
