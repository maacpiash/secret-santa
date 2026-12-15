---
title: Delete accounts and parties after typing DELETE
parent: Decisions
nav_order: 18
status: accepted
date: 2026-12-11
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Delete accounts and parties after typing DELETE

## Context and Problem Statement

People need to be able to leave the app entirely, and to clean up a second account made by Google before linking it to their main one ([Let people link a Google account with another address](017-let-people-link-a-google-account-with-another-address.md)). Hosts need to clean up a test party, a duplicate, or one that fell through. Both can't be undone, and both touch other people's parties. What happens to everything that depends on what's deleted, and how hard should it be to do by accident?

## Decision Drivers

- A party without a host couldn't be run.
- Foreign keys must stay consistent at every step.
- It can't be undone, so it shouldn't happen by a slip.
- Co-hosts already run everything else in a party.
- No email may give away a pairing.

## Considered Options

For accounts:

- Better Auth's `deleteUser`
- Keep parties that are left with no host
- Refuse while the person is in a locked or drawn party
- Our own deletion in one `db.batch()`

For parties:

- Only the creator, only before the draw
- Soft delete (a `deleted` status)
- Any host, at any stage, in one guarded `DELETE`

For both, whether to email everyone.

## Decision Outcome

Chosen options: "our own deletion in one `db.batch()`" and "any host, at any stage, in one guarded `DELETE`", both after typing `DELETE`, with nobody emailed.

- **Accounts** (`deleteAccount`): parties the person created or hosts alone are deleted, they're removed from the rest (with a drop-out repair where drawn, see [Repair the loop when someone drops out after the draw](023-repair-the-loop-when-someone-drops-out-after-the-draw.md)), and their invites are handed to another host. It needs a login from the last day, the same rule Better Auth applies to its own sensitive actions. The platform owner can't delete their own account.
- **Parties** (`deleteParty`): one `DELETE`, guarded on the actor still being an approved host; everything else cascades.
- Typing `DELETE` because neither can be undone, and a party is for everyone in it.
- No email: there's no pairing to protect, and a host who deletes a live party can tell people in their own words.

### Consequences

- Good, because people can leave entirely, or clean up a duplicate account and then link Google.
- Good, because no party is ever left without a host.
- Good, because hosts can clean up without asking the platform owner.
- Bad, because a co-host can delete a party others worked on; that's the trust co-hosting already implies.
- Bad, because nothing tells guests a party was deleted, unless a host does.

### Confirmation

`features/auth/delete-account.test.ts` and the deletion tests in `account.test.ts` (DELETE typed exactly, a login from the last day); `features/parties/delete-party.test.ts` and `delete-party-routes.test.ts`; `tests/e2e/confirmations.spec.ts` deletes a party in real browsers, through the popover and through the fallback page.

## Pros and Cons of the Options

### Better Auth's `deleteUser`

- Good, because it's built in.
- Bad, because it isn't atomic with our own tables.

### Keeping hostless parties, or refusing in locked or drawn parties

- Bad, because a hostless party can't be run, and refusing traps people in the app until a party ends.

### Only the creator, or only before the draw

- Bad, because co-hosts already run everything else, and parties that fell through are often drawn.

### Soft delete

- Good, because it could be undone.
- Bad, because every query would have to skip a `deleted` status.

### Emailing everyone

- Bad, because it's another email with nothing to act on, and the host can say it better.

## More Information

- 9 December 2026: self-service account deletion (`b6f7517`, former decision 38), straight after refusing to link Google to another account's address, which made a way to delete the duplicate account necessary.
- 11 December 2026: hosts can delete a party (`f2b8c9f`, former decision 64), using the same typed confirmation.
- Related: [Confirm actions and open menus with popovers](014-confirm-actions-and-open-menus-with-popovers.md), [Enforce party rules with guarded SQL and triggers](006-enforce-party-rules-with-guarded-sql-and-triggers.md).
