---
title: Serve the app from its own origin
parent: Decisions
nav_order: 2
status: accepted
date: 2026-12-08
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Serve the app from its own origin

## Context and Problem Statement

The app needs a public address. It's tempting to put it under a path on a domain that already serves something else, such as a link shortener (`short.example/santa`), because that address is short and easy to share. Should the app live under a path on a shared domain, or at the root of a hostname of its own?

## Decision Drivers

- Login cookies and sessions must not be readable by anything else on the same origin.
- Configuration (cookies, routes, CSP) should stay simple.
- The address people share should still be short.
- Anyone deploying the app should be able to use their own domain, or a `workers.dev` subdomain.

## Considered Options

- The app at a path on a domain shared with other apps (`short.example/santa`)
- The app at the root of its own hostname (`santa.example.com`, or `<worker>.<account>.workers.dev`), with any short link as a redirect to it

## Decision Outcome

Chosen option: "the root of its own hostname", because paths aren't a security boundary: everything on a domain shares one origin, so cookies, storage and any XSS elsewhere on it would reach the app.

### Consequences

- Good, because the app gets its own origin and can use `__Host-` cookies.
- Good, because routes and policies only have to describe one app, with no path prefix.
- Good, because the same code runs on any hostname: `BETTER_AUTH_URL` names it, and nothing else does.
- Neutral, because a short link elsewhere still works: it's just a redirect.
- Bad, because the hostname has to be set up: a Workers Custom Domain, or `workers.dev` turned on.

### Confirmation

Every route lives at the root, with no path prefix. `wrangler.jsonc` serves the Worker on one hostname, and preview URLs are off, since they'd be a second way in. Cookie names on https start with `__Host-` ([development.md](../development.md#gotchas)).

## Pros and Cons of the Options

### A path on a shared domain

- Good, because the address is short with no redirect.
- Bad, because it shares an origin (cookies, storage, XSS) with everything else on that domain.
- Bad, because every route and cookie would need the path prefix.

## More Information

- Decided on 8 December 2026 when the project was set up (`dd67e2c`, former decision 2). The app was first planned at a path on an existing link shortener's domain; it went live on a custom subdomain of its own the same day (`6837b2a`), with the shortener's path as a redirect.
- Details: [deployment.md](../deployment.md).
