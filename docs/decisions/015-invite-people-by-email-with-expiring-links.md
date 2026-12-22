---
title: Invite people by email with expiring links
parent: Decisions
nav_order: 15
status: accepted
date: 2026-12-11
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Invite people by email with expiring links

## Context and Problem Statement

Hosts invite people by typing their addresses. Each person gets their own link, which works only for their address. Links are stored as hashes, people put things off, some invitees left or were removed earlier, and some open the invite and then log in with a different address. How should email invites behave?

## Decision Drivers

- Only a hash of each link is stored, so an old link can't be sent again.
- At most one open invite per address per party.
- Invites are how people who left, or were removed, come back.
- Nobody should be left waiting for a code that never comes.
- What a stranger can learn about who may sign up must stay limited.

## Considered Options

For expiry and resending:

- No expiry
- Resend the old link
- Expire after 14 days; resend replaces the token and the expiry on the same row

For accepting:

- A plain insert into `party_members`
- A separate "rejoin" flow
- An upsert, guarded on the party being open and the invite still live, batched with marking the invite accepted

For a browser that opened an invite and then types another address:

- The same code page as everyone else
- Pre-filling the invited address on the login form
- Naming the invited address on the login form, and sending nothing

## Decision Outcome

Chosen options:

- "**14 days, resend replaces the token in place**", because it's long enough for a family to get round to it, and replacing in place keeps the one-open-invite rule without a revoke and an insert.
- "**An upsert**", because people who left or were removed already have a row (the primary key), and invites are how they come back. Pending members get approved, and roles only go up: an invite never demotes anyone.
- "**Name the invited address**", because the invite page has already shown this browser the address, so naming it protects nothing, and the person was otherwise left waiting for a code that never came. This applies only to a live invite and an address with no account; nothing is sent or counted.

Hosts also see invited addresses on the invites page, because they typed them and need them to resend or revoke. Member lists elsewhere show names only.

### Consequences

- Good, because people who left can come back by invite, and a pending member who accepts is approved.
- Good, because an expired invite is renewed by inviting the address again.
- Good, because someone who used the wrong address is told which one the invite is for.
- Bad, because the identical code page now has one exception, which has to stay narrow (live invite, this browser, no account).
- Neutral, because addresses are visible to hosts on one page only.

### Confirmation

`application/invites.test.ts` (the lifecycle both kinds of invite share), `features/invites/accept-invite.test.ts` (including an accept racing a revoke), `send-invites.test.ts`, `routes.test.ts`, and `features/auth/invite-address.test.ts` for the address hint.

## Pros and Cons of the Options

### No expiry

- Good, because nobody's link stops working.
- Bad, because a forgotten link stays live forever.

### Resend the old link

- Bad, because it's impossible: only the hash is stored.

### A plain insert, or a separate rejoin flow

- Bad, because a plain insert fails for anyone who already has a row, and a separate flow duplicates accepting.

### Keep the identical code page, or pre-fill the address

- Good, because the identical page reveals nothing to strangers.
- Bad, because the person waits for a code that never comes; pre-filling would also put the address in front of anyone who opens the link.

## More Information

- 8 December 2026: invites, expiry, the upsert and showing addresses to hosts came with invites and leaving (`43e93dd`, former decisions 30, 31 and 32). The upsert came from asking why someone who left couldn't come back even with an invite.
- 11 December 2026: the address hint, after checking what happens when someone opens an invite and types a different address (`12b6cc4`, `0b56990`, former decision 56). Organiser invites came the same day and share the table and the expiry ([Make organisers by invite and give the platform owner an overview](025-make-organisers-by-invite-and-give-the-platform-owner-an-overview.md)).
- Details: [product-rules.md](../product-rules.md#email-invite-itoken), [auth.md](../auth.md#one-email-box).
