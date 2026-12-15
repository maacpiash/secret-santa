---
title: Keep local config in .env with a separate cookie secret
parent: Decisions
nav_order: 11
status: accepted
date: 2026-12-08
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Keep local config in .env with a separate cookie secret

## Context and Problem Statement

Locally, Wrangler reads secrets and variables from either `.dev.vars` or `.env`, never both. The app also signs a few cookies of its own (the browser a code belongs to, the join cookie), next to Better Auth's own signed cookies. Where does local config live, and which key signs our cookies?

## Decision Drivers

- A familiar file that other tools also understand.
- One key per purpose.

## Considered Options

- `.dev.vars` for local config
- `.env` for local config
- Signing our cookies with `BETTER_AUTH_SECRET`
- A separate `COOKIE_SECRET` for our cookies

## Decision Outcome

Chosen options: "`.env`" and "a separate `COOKIE_SECRET`", because `.env` is familiar and Wrangler supports it, and a separate secret avoids reusing Better Auth's key for a different purpose.

### Consequences

- Good, because the local setup looks like most projects'.
- Good, because rotating one key doesn't affect the other's cookies.
- Bad, because a `.dev.vars` file, if one ever appears, makes Wrangler ignore `.env` without saying so.
- Bad, because there's one more secret to set in every environment.

### Confirmation

[development.md](../development.md#configuration) lists both secrets; `wrangler.jsonc` lists `COOKIE_SECRET` in `secrets.required`. AGENTS.md hard rule 5: never commit `.env`.

## More Information

- Decided on 8 December 2026 when the project was set up (`dd67e2c`, former decisions 19 and 20).
- The end-to-end tests don't read `.env`: they pass fixed test values in their own env file ([Test in real browsers with Playwright](028-test-in-real-browsers-with-playwright.md)).
