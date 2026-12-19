---
title: Render pages on the server with hono/jsx
parent: Decisions
nav_order: 9
status: accepted
date: 2026-12-11
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Render pages on the server with hono/jsx

## Context and Problem Statement

The app is a handful of forms and lists: create a party, invite people, approve them, draw, see your recipient. How should pages be built, and, once every page got a header naming who's logged in, how should the layout know who that is?

## Decision Drivers

- Little interactivity is needed.
- Fewer moving parts: no client bundle, no build step if possible.
- Pages must work under a strict Content Security Policy.
- Adding the header shouldn't mean touching every page and route.

## Considered Options

- A single-page app
- Server-rendered pages from the `cloudflare-workers+vite` template
- Server-rendered `hono/jsx` with plain forms, from the plain `cloudflare-workers` template

For the logged-in user in the layout:

- A `user` prop on `Layout`, passed from every page
- Hono's JSX `Context`
- Hono's `contextStorage()`, which needs the `nodejs_als` compatibility flag

## Decision Outcome

Chosen option: "server-rendered `hono/jsx` with plain forms, no Vite", because the app needs little interactivity, and pages that are plain HTML forms need no client code at all. Vite can be added later if client components are ever needed.

For the header: "`contextStorage()`", because passing the user through about 30 page components would touch every page and every route for the same two lines. Only the layout reads it, and only `c.var.user`. The `nodejs_als` flag turns on AsyncLocalStorage only, not all of `nodejs_compat`.

### Consequences

- Good, because pages work without JavaScript, which is what lets the strict CSP allow no scripts ([Allow scripts only by nonce on the pages that need them](019-allow-scripts-only-by-nonce-on-the-pages-that-need-them.md)).
- Good, because there's no build step or client bundle.
- Bad, because the few interactive bits (confirmations, menus, the message editor) need native HTML features or small scripts allowed one by one.
- Bad, because the layout reads request state implicitly, which a reader of a page component can't see.

### Confirmation

`src/presentation/views/site-header.test.ts` checks the header for logged-in users, logged-out users and the platform owner.

## Pros and Cons of the Options

### A single-page app

- Good, because rich interactivity would be easy.
- Bad, because it needs a client bundle, an API and scripts under the CSP, for an app that is mostly forms.

### The `cloudflare-workers+vite` template

- Good, because client components are ready if needed.
- Bad, because it's a build step the app doesn't need yet.

### A `user` prop on `Layout`, or Hono's JSX `Context`

- Bad, because both need code in every route (a prop, or a provider) for something only the layout uses.

## More Information

- 8 December 2026: server-rendered `hono/jsx` decided when the project was set up (`dd67e2c`, former decision 17).
- 11 December 2026: `contextStorage()` for the header bar (`81dbbfa`, former decision 62).
- Details: [ARCHITECTURE.md](../../ARCHITECTURE.md), [conventions.md](../../.agents/docs/conventions.md).
