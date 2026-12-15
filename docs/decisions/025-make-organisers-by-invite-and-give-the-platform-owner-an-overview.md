---
title: Make organisers by invite and give the platform owner an overview
parent: Decisions
nav_order: 25
status: accepted
date: 2026-12-11
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Make organisers by invite and give the platform owner an overview

## Context and Problem Statement

Only organisers can create parties ([Separate platform roles from party roles](004-separate-platform-roles-from-party-roles.md)), and until now the only way to make one was by hand in the database. The platform owner needs to make people organisers, take that away, and see what parties exist, without reading anyone's pairing or every party's members. How are organisers made and removed, and what does the platform owner see?

## Decision Drivers

- Features never import each other, and the party invite pages are built around a party.
- The sign-up gate should check both kinds of invite the same way.
- Accepting must never demote anyone, least of all the platform owner.
- Creating parties is the platform role; running one is the party role.
- Party pages keep one rule: members only.

## Considered Options

For organiser invites:

- Handle both kinds at `/i/<token>`, in the invites feature
- A separate table for organiser invites
- Organiser invites in the platform feature, at `/o/<token>`, sharing the `invites` table

For removing an organiser:

- Remove them from their parties too
- Take away the platform role only; their parties carry on

For the overview:

- Owners' names only
- A read-only page for every party
- Hosts named with their addresses, guests counted, and only the platform owner's own parties opened

## Decision Outcome

Chosen options: "organiser invites at `/o/<token>`, sharing the `invites` table", "take away the platform role only" and "hosts with addresses, guests counted", because:

- the platform feature can't import the invites feature, and one table keeps the sign-up gate's check the same for both kinds;
- organiser invites share the 14-day expiry (`domain/invite-expiry.ts`) and the per-account invite rate limit with party invites ([Invite people by email with expiring links](015-invite-people-by-email-with-expiring-links.md));
- accepting changes the role only from `user`, so it can never demote the platform owner;
- taking away the platform role needn't touch the party role, so their parties carry on;
- hosts' addresses let the platform owner reach them, guests needn't be named for an overview, and party pages stay members-only.

### Consequences

- Good, because organisers are made without touching the database.
- Good, because removing an organiser never breaks a party in progress.
- Good, because the overview reveals no guest names and no pairings.
- Bad, because the platform owner can't open a party they aren't in, even to help.

### Confirmation

`features/platform/organiser-invites.test.ts`, `platform-overview.test.ts` and `routes.test.ts`.

## Pros and Cons of the Options

### Both kinds at `/i/<token>`

- Bad, because the invite pages are built around a party, and it would mix two features.

### A separate table

- Bad, because the sign-up gate would check two tables.

### Removing them from their parties

- Bad, because it breaks parties guests are counting on.

### A read-only page for every party

- Bad, because it shows the platform owner names they needn't see.

## More Information

- Decided on 11 December 2026 when the platform and organisers were documented (`ce24810`, former decisions 54 and 55).
- Details: [product-rules.md](../product-rules.md).
