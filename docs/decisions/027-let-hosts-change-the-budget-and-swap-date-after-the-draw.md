---
title: Let hosts change the budget and swap date after the draw
parent: Decisions
nav_order: 27
status: accepted
date: 2026-12-11
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Let hosts change the budget and swap date after the draw

## Context and Problem Statement

All of a party's details used to be frozen at the draw. But hosts often settle the budget and the swap date late, after names are drawn. Other details are part of what guests have already been sent: the party's name, and the address its emails come from. Which details can change after the draw, and who is told?

## Decision Drivers

- Nothing that changes who's buying for whom.
- Later emails, such as a new recipient after a drop-out, should come from the same sender as the draw email.
- Everyone should see the current budget and date.
- No email nobody needs.

## Considered Options

- Freeze everything at the draw (as before)
- Let everything change
- Let the budget and swap date change; keep the name and party email name; email nobody

## Decision Outcome

Chosen option: "let the budget and swap date change", because neither changes who's buying for whom, and hosts do settle them late.

- `updateParty` guards the full details on `status != 'drawn'`, and the gift details not at all.
- A drawn party's edit form has only those two fields.
- The reveal page and party page read them each time, so everyone sees the change straight away; a draw email that's already gone out keeps what it said.
- The name and the address party emails come from stay as the draw email had them.
- Nobody is emailed about a change.

### Consequences

- Good, because hosts can set the budget and date when they know them.
- Good, because later emails come from the sender guests already know.
- Bad, because a draw email that named a budget can be out of date; the reveal page has the current one.
- Bad, because guests aren't told of a change unless they look, or a host tells them.

### Confirmation

`features/parties/update-party.test.ts` and `edit-party-routes.test.ts`.

## Pros and Cons of the Options

### Freezing everything

- Good, because what the draw email said stays true.
- Bad, because hosts can't settle the budget or date late.

### Letting everything change

- Bad, because later emails would come from a different sender, and the party's name would no longer match the draw email.

### Emailing everyone on a change

- Bad, because it's an email for each edit; the hosts can tell people in their own words.

## More Information

- Decided on 11 December 2026 (`839d9d2`, former decision 61), after asking why the budget couldn't be set after the draw.
- Details: [product-rules.md](../product-rules.md).
