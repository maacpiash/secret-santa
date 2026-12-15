---
title: Show each person only their own pairing
parent: Decisions
nav_order: 5
status: accepted
date: 2026-12-10
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Show each person only their own pairing

## Context and Problem Statement

The point of Secret Santa is that nobody knows who drew them. Hosts usually play too, and a platform owner can see everything else on the platform. Who, if anyone, should be able to see who drew whom?

## Decision Drivers

- A host who's also playing must not be able to spoil it, even by accident.
- Nobody should have to remember not to look.
- After someone drops out, the server needs the whole loop to repair it ([Repair the loop when someone drops out after the draw](023-repair-the-loop-when-someone-drops-out-after-the-draw.md)).

## Considered Options

- A view of all pairings for hosts (or the platform owner)
- No screen shows all pairings, and no code reads anyone's assignment but the viewer's
- Nobody sees a pairing but their own; only `application/drop-out.ts` reads other assignments, on the server, to repair the loop

## Decision Outcome

Chosen option: "nobody sees a pairing but their own; only `drop-out.ts` reads other assignments", because what matters is that no page, email or log shows a pairing; reading the loop on the server to draw or repair it shows nothing to anyone.

This is AGENTS.md hard rule 2: pages, emails and logs show only the assignment where `giver_id` is the current user, and only `application/drop-out.ts` reads other assignments.

### Consequences

- Good, because a co-host or the platform owner can't spoil the draw, and doesn't have to try not to.
- Good, because a drop-out can be repaired instead of cancelling the whole draw.
- Bad, because when something goes wrong with a draw, nobody can check it in the app; the platform owner fixes it by hand in the database.
- Bad, because every new page, email and log line has to be checked against the rule.

### Confirmation

`features/draw/get-my-recipient.ts` reads one row: the one where `giver_id` is the viewer. Flow and end-to-end tests check that the host's party page shows no reveal card and that no email names a recipient (`tests/flows/party-lifecycle.test.ts`, `tests/e2e/party.spec.ts`). Audit events hold ids only, never names, and `presentation/audit-log.test.ts` checks that no event holds an email address, a name or a token ([logging.md](../logging.md)).

## Pros and Cons of the Options

### A view of all pairings for hosts

- Good, because a host could check that the draw looks right.
- Bad, because a host who's playing would see who drew them.

### No code reads anyone's assignment but the viewer's

- Good, because it's the simplest rule to check.
- Bad, because a drop-out after the draw could only be handled by cancelling the draw, since repairing the loop needs the whole loop.

## More Information

- 8 December 2026: "no screen shows all pairings" decided when the project was set up (`dd67e2c`, former decision 10).
- 10 December 2026: reworded to allow the server to read the loop for repairs, when exclusions and loop repairs were added (`2866830`, former decision 52).
- Related: [Draw names into one secret loop](022-draw-names-into-one-secret-loop.md), where the draw email holds only a link.
- Details: [product-rules.md](../product-rules.md#privacy-rules).
