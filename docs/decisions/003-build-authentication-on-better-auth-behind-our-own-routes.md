---
title: Build authentication on Better Auth behind our own routes
parent: Decisions
nav_order: 3
status: accepted
date: 2026-12-08
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Build authentication on Better Auth behind our own routes

## Context and Problem Statement

The login design ([Log in with email codes, magic links or Google](001-log-in-with-email-codes-magic-links-or-google.md)) needs sessions, email codes, magic links, Google and account linking, plus one thing no library offers: a code that only works in the browser that asked for it. Sign-up must also be gated, because only invited people may create an account. Should we build this ourselves, or on a library, and where does the gate go?

## Decision Drivers

- Sessions, OAuth and token hashing are easy to get subtly wrong.
- Every way to create an account, including Google's callback, must pass the sign-up gate.
- Nothing about a response (its timing or its wording) should reveal whether an address may sign up.

## Considered Options

- Hand-rolled authentication on Hono primitives
- Better Auth, with our own routes in front of the code and magic-link flows, and the gate in our routes
- Better Auth, with our own routes in front, and the gate in Better Auth's `user.create.before` hook

## Decision Outcome

Chosen option: "Better Auth with our routes in front, and the gate in its `user.create.before` hook", because the library covers sessions, Google, linking and hashed tokens, the one custom need is a thin wrapper, and the hook is the only place every sign-up path passes through.

- Better Auth's own endpoints for the code and magic-link flows are disabled; our routes call it.
- The sign-up gate lives in the `user.create.before` hook (AGENTS.md hard rule 7).
- Emails go out after the response (`ctx.waitUntil`), and someone who isn't allowed to sign up sees the same page as someone who is.

### Consequences

- Good, because sessions, Google and account linking come from a maintained library.
- Good, because a Google sign-up can't skip the gate.
- Good, because neither response time nor content reveals whether an address is allowed in.
- Bad, because Better Auth upgrades need care: our routes depend on how it behaves, and its endpoints have to stay disabled.
- Bad, because a person who isn't on the list is never told so; they just don't get a code.

### Confirmation

Auth tests (19 Better Auth checks and 29 HTTP checks, listed in [testing.md](../testing.md)): a stranger gets the same "enter code" page with no email sent and no account made; removing the join cookie between requesting and entering the code makes the hook refuse; Better Auth's disabled endpoints answer 404.

## Pros and Cons of the Options

### Hand-rolled authentication on Hono primitives

- Good, because there'd be nothing to work around.
- Bad, because we'd own sessions, OAuth, linking and token hashing, and their security bugs.

### The gate only in our routes

- Good, because it sits next to the rest of our login code.
- Bad, because Google's callback creates accounts without passing through our routes.

## More Information

- Decided on 8 December 2026 when the project was set up (`dd67e2c`, former decisions 5, 6 and 21). On 10 December, every Better Auth HTTP endpoint except Google's callback was routed away and added to `disabledPaths` as a second layer (`b38ce17`).
- Details: [auth.md](../auth.md), including [the sign-up gate](../auth.md#the-sign-up-gate) and [Better Auth's HTTP endpoints](../auth.md#better-auths-http-endpoints).
