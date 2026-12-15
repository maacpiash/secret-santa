---
title: Manage members from the party page
parent: Decisions
nav_order: 13
status: accepted
date: 2026-12-08
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Manage members from the party page

## Context and Problem Statement

Hosts approve, remove and promote people, and choose who's in the draw. Guests sometimes need to drop out. Membership is its own feature, and features can't import each other. Where do hosts manage people, and can guests leave on their own?

## Decision Drivers

- Hosts should manage a party from one page.
- Features stay decoupled: they may share URLs, not imports.
- Nobody should need a host's help to drop out before the lock.
- The schema should stay simple.

## Considered Options

For where hosts manage people:

- A separate members page owned by the membership feature
- Buttons on the party page, rendered by the parties feature, posting to membership's routes

For leaving:

- Only owners can remove people
- Members leave on their own while the party is open, recorded with a separate `left` status
- Members leave on their own while the party is open, recorded as removed; owners step down as they leave

## Decision Outcome

Chosen options: "buttons on the party page" and "members leave on their own, recorded as removed", because one page manages a party while the features share only URLs, and one status keeps the schema simple: the `last_owner` trigger already stops the last host leaving.

- Leaving is confirmed in a popover, with a page as the fallback ([Confirm actions and open menus with popovers](014-confirm-actions-and-open-menus-with-popovers.md)).
- After the draw, leaving and removal hand the leaver's recipient on ([Repair the loop when someone drops out after the draw](023-repair-the-loop-when-someone-drops-out-after-the-draw.md)).

### Consequences

- Good, because everything about a party is on its page.
- Good, because guests can drop out themselves before the lock.
- Bad, because "left" and "removed by a host" look the same in the data.
- Bad, because people who left can't come back through the share link either: they need an invite ([Invite people by email with expiring links](015-invite-people-by-email-with-expiring-links.md)).

### Confirmation

`features/membership/leave-party.test.ts`, `owner-actions.test.ts` and `routes.test.ts`; the last owner can't leave (the `last_owner` trigger, [data-model.md](../data-model.md)).

## Pros and Cons of the Options

### A separate members page

- Good, because the membership feature would own its own page.
- Bad, because hosts would manage one party across two pages.

### A separate `left` status

- Good, because leaving and removal could be told apart.
- Bad, because adding it means rebuilding the table for its `CHECK`.

### Letting people who left rejoin through the link

- Bad, because telling them apart from removed people needs a `removed_by` column.

## More Information

- 8 December 2026: owner actions on the party page came with parties and membership (`1fe898c`, former decision 27); leaving came with invites (`43e93dd`, former decision 28).
- 11 December 2026: each person's actions moved into a "⋯" menu on the People list (`81dbbfa`).
- Details: [product-rules.md](../product-rules.md#membership).
