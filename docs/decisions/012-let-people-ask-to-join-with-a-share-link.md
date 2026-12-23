---
title: Let people ask to join with a share link
parent: Decisions
nav_order: 12
status: accepted
date: 2026-12-23
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Let people ask to join with a share link

## Context and Problem Statement

Hosts often organise in a group chat, where typing everyone's email address is a chore. A link anyone in the chat can open is easier, but it can be forwarded, it's only stored as a hash, and someone a host removed could click it again. How should share links work?

## Decision Drivers

- Only a hash of each link is stored, so the raw token must never end up in a URL or a log, and should live nowhere longer than it takes to show it.
- Refreshing a page must not repeat what made it (here, replacing the link the host just copied).
- A host's decision to decline or remove someone must stick.
- A link to a party nobody can join any more is useless.

## Considered Options

For showing a new link:

- Redirect with the token in the query string
- Redirect with the token in a flash cookie
- Show it in the POST response, with `Cache-Control: no-store`

For when links work:

- In any party status
- Only while the party is open (turning a link off allowed in any status)

For people who were removed:

- Asking again puts them back to pending
- They can't come back through the link; hosts can invite them back

## Decision Outcome

Chosen options: "redirect with the token in a flash cookie", "only while open" and "removed people can't come back through the link", because:

- the token stays out of URLs, and the page reached by the redirect can be refreshed: the browser reloads it instead of posting again and making another link. The cookie is signed, `HttpOnly`, `__Host-` on https, lasts 60 seconds, holds the party's id, and the party page clears it the first time it loads (`keepNewShareLink` and `takeNewShareLink` in `presentation/cookies.ts`);
- a link to a locked party could only say "closed", and hosts can unlock first;
- otherwise declining or removing someone would be undone by them clicking the link again.

Everyone who joins by link is pending until a host approves them.

### Consequences

- Good, because the link can't leak through browser history or server logs.
- Good, because refreshing the party page after making a link reloads it, without making another.
- Neutral, because the token sits in this browser's cookies for at most a minute, and is sent back once.
- Good, because removing someone sticks; hosts can still invite them back by email.
- Bad, because a lost link can't be shown again: the host makes a new one, which turns off the old one. That includes refreshing the page right after making it.

### Confirmation

`features/parties/share-link.test.ts`, `features/parties/share-link-routes.test.ts` (shown once, refresh shows nothing) and `features/membership/join-via-link.test.ts`, including joining while an owner locks; product rules in [product-rules.md](../product-rules.md#share-link-ptoken).

## More Information

- Decided on 8 December 2026 with parties and share-link membership (`1fe898c`, former decisions 23, 24 and 25).
- 23 December 2026: showing a new link changed from "show it in the POST response" to "redirect with the token in a flash cookie" (`09c8f58`). Refreshing that response asked to send the form again, and doing so replaced the link the host had just copied.
- Related: [Invite people by email with expiring links](015-invite-people-by-email-with-expiring-links.md), the other way in.
