---
title: Let people ask to join with a share link
parent: Decisions
nav_order: 12
status: accepted
date: 2026-12-08
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Let people ask to join with a share link

## Context and Problem Statement

Hosts often organise in a group chat, where typing everyone's email address is a chore. A link anyone in the chat can open is easier, but it can be forwarded, it's only stored as a hash, and someone a host removed could click it again. How should share links work?

## Decision Drivers

- Only a hash of each link is stored, so the raw token must never end up in a URL, a log or a cookie.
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

Chosen options: "show it in the POST response", "only while open" and "removed people can't come back through the link", because:

- the raw token then exists only in the one response that shows it;
- a link to a locked party could only say "closed", and hosts can unlock first;
- otherwise declining or removing someone would be undone by them clicking the link again.

Everyone who joins by link is pending until a host approves them.

### Consequences

- Good, because the link can't leak through browser history, server logs or a cookie.
- Good, because removing someone sticks; hosts can still invite them back by email.
- Bad, because a lost link can't be shown again: the host makes a new one, which turns off the old one.

### Confirmation

`features/parties/share-link.test.ts` and `features/membership/join-via-link.test.ts`, including joining while an owner locks; product rules in [product-rules.md](../product-rules.md#share-link-ptoken).

## More Information

- Decided on 8 December 2026 with parties and share-link membership (`1fe898c`, former decisions 23, 24 and 25).
- Related: [Invite people by email with expiring links](015-invite-people-by-email-with-expiring-links.md), the other way in.
