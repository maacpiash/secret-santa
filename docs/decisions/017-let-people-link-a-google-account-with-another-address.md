---
title: Let people link a Google account with another address
parent: Decisions
nav_order: 17
status: accepted
date: 2026-12-09
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Let people link a Google account with another address

## Context and Problem Statement

People are often invited at a work or personal address but sign in to Google with a Gmail address. By default, Better Auth only links a Google account whose address matches. Someone who logs in both ways should land in the same account, without one address ever opening two accounts. How should Google linking work?

## Decision Drivers

- Logging in by email or by Google should open the same account.
- One address must never open two accounts, depending on how you log in.
- Linking must not be able to take over someone else's account.

## Considered Options

- Link only matching addresses (Better Auth's default)
- Let logged-in users link a Google account with a different address, from `/account`
- Merge two existing accounts
- A change-email flow

And when the Google address is another account's email:

- Allow it
- Merge the accounts
- Refuse it

## Decision Outcome

Chosen options: "link a Google account with a different address, from `/account`" and "refuse when the Google address is another account's email", because people sign in to Google with a different address from the one they were invited at, and refusing is the only way to keep one address from opening two accounts.

- Linking needs a live session, and Better Auth refuses a Google account that already belongs to someone else (`allowDifferentEmails`).
- Unlinking is allowed even when it's the only `account` row: email logins have no `account` row, so "last account" doesn't mean "last way in".
- `validateUserInfo` refuses the link when the Google address is another account's email. `/link-social` is disabled over HTTP, because its ID-token variant skips that check, so linking only runs through our route.
- Unlinking keeps Better Auth's default of asking for a recent login when the session is over a day old.

### Consequences

- Good, because email and Google logins open the same account.
- Good, because no address ever opens two accounts.
- Bad, because someone who already made a second account by Google has to delete it before linking; the error suggests that, and [Delete accounts and parties after typing DELETE](018-delete-accounts-and-parties-after-typing-delete.md) makes it possible.

### Confirmation

`features/auth/account.test.ts`, with a faked Google callback (`tests/fake-google.ts`): linking a different address, refusing a Google account that logs in to someone else's account, and refusing an address that's another account's email.

## Pros and Cons of the Options

### Matching addresses only

- Good, because it's the default and needs no code.
- Bad, because people with a Gmail for Google and another address for invites can't use both.

### Merging accounts

- Good, because nobody has to delete anything.
- Bad, because merging two accounts' parties, roles and draws is complex and easy to get wrong.

### Allowing a link to another account's address

- Bad, because one address would then open two accounts, depending on how you log in.

## More Information

- 9 December 2026: linking with a different address (`5808f7c`, former decision 36), then refusing another account's address (`57dd393`, former decision 37). They were committed separately, as two atomic changes. This came from asking how to log in with a non-Gmail address and with Google into the same account, and what happens when the Google account already has an account of its own.
- Details: [auth.md](../auth.md#linking-google-with-a-different-address).
