---
title: Separate platform roles from party roles
parent: Decisions
nav_order: 4
status: accepted
date: 2026-12-08
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Separate platform roles from party roles

## Context and Problem Statement

One person can be in many parties, hosting one and a guest in another. Someone also has to run the platform itself, from the very first deployment, without manual SQL. How should accounts, roles and access be modelled?

## Decision Drivers

- Access to a party should come from being in it, not from how the account was created.
- The first administrator should be set up the same way in every environment.
- There must only ever be one platform owner, whatever the app does.
- Parties should be able to have several hosts (co-hosts).

## Considered Options

- Accounts per party
- One global "admin" concept for everything
- Global accounts, with a platform role (`user.role`) separate from a party role (`party_members.role`), and one platform owner set by `PLATFORM_OWNER_EMAIL`

## Decision Outcome

Chosen option: "global accounts with separate platform and party roles", because it lets one person be in many parties with a different role in each, and keeps "who runs the platform" apart from "who runs this party".

- **Accounts are global.** Access to a party comes from `party_members`; the lock rule belongs where people join a party, not at sign-up. Sign-up is still gated, so there are no orphan accounts.
- **One platform owner:** the account that signs up with `PLATFORM_OWNER_EMAIL` gets `user.role = 'admin'`, and a partial unique index makes the database refuse a second one.
- **Party roles** (`owner`, `guest`) are per party, and a party can have several owners.

### Consequences

- Good, because the platform owner is set up without manual SQL, the same way in every environment.
- Good, because the database, not just the app, guarantees there's one platform owner.
- Good, because more tenants later is a policy change, not a schema change.
- Bad, because checks must always ask the right question: "may this person create parties?" (platform role) and "may they manage this one?" (party role) are different.

### Confirmation

Data model tests: a second `admin` is rejected. Auth tests: the platform owner signs up as `admin`, with the email lowercased, and a sign-up request sending `role: 'admin'` still makes a `user` ([testing.md](../testing.md)).

## Pros and Cons of the Options

### Accounts per party

- Good, because each party would be fully isolated.
- Bad, because one person in two parties would need two accounts.

### One global "admin" concept

- Good, because there'd be one role to check.
- Bad, because a co-host would have to be a platform admin, or parties couldn't have co-hosts.

### The first sign-up without an invite becomes admin, or promotion by manual SQL

- Bad, because the first case lets whoever finds the site first take it over, and the second needs a manual step in every environment.

## More Information

- Decided on 8 December 2026 when the project was set up (`dd67e2c`, former decisions 7, 8 and 9).
- Later: organisers, a platform role between `user` and `admin`, in [Make organisers by invite and give the platform owner an overview](025-make-organisers-by-invite-and-give-the-platform-owner-an-overview.md).
- Details: [product-rules.md](../product-rules.md#roles), [auth.md](../auth.md#roles-and-the-platform-owner).
