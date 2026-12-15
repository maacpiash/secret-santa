---
title: Let hosts keep pairs from drawing each other
parent: Decisions
nav_order: 24
status: accepted
date: 2026-12-10
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Let hosts keep pairs from drawing each other

## Context and Problem Statement

Couples and housemates shouldn't draw each other: they'd buy for each other anyway. Hosts know who these pairs are. Exclusions make some draws impossible, and a random draw with rules is easy to bias. Who sets exclusions, who can see them, how are they enforced, and how does the draw find a loop that respects them?

## Decision Drivers

- The spouse case is symmetric.
- Guests seeing exclusions would narrow down who drew them.
- The draw and the repairs after it must respect exclusions whatever the app does.
- Every allowed loop should be equally likely, where possible.
- A host's click must finish quickly, even when no draw exists.

## Considered Options

For the rules:

- One-way rules
- Set by the platform owner only
- Guests see their own
- Pairs, both ways, set by hosts only while the party is open, visible only to hosts

For drawing:

- Reshuffle until a loop fits
- A search only
- Up to 2000 uniform reshuffles, then a bounded randomised search, refusing if none

## Decision Outcome

Chosen options: "pairs, both ways, set by hosts" and "reshuffles, then a bounded search", because:

- pairs are symmetric, so one rule covers both directions; the `exclusions` table stores the smaller id first;
- only hosts see them, so guests learn nothing about who might have drawn them;
- triggers refuse new pairs unless the party is open, and any assignment between a pair, so the draw and repairs stay honest whatever the app does;
- reshuffling keeps every allowed loop equally likely and passes within a few tries for couples; the search handles dense exclusions (though not uniformly), and its step limit bounds a host's click when no draw exists.

### Consequences

- Good, because couples never draw each other, even through a drop-out repair ([Repair the loop when someone drops out after the draw](023-repair-the-loop-when-someone-drops-out-after-the-draw.md)).
- Good, because draws with a few couples are uniform.
- Bad, because with dense exclusions the draw isn't uniform.
- Bad, because the draw can be refused when exclusions leave no loop; the host is told and nothing is written.

### Confirmation

`features/draw/exclusions.test.ts`, `shuffle.test.ts`, `infrastructure/data/draw-triggers.test.ts` and `domain/gift-loop.test.ts`; migrations `0005` and `0006` hold the table and its triggers.

## Pros and Cons of the Options

### One-way rules

- Bad, because the common case needs two, and a forgotten one breaks it.

### The platform owner only

- Bad, because hosts know their guests; the platform owner doesn't.

### Guests seeing their own

- Bad, because it narrows down who drew them.

### Reshuffle only

- Bad, because it fails on dense exclusions.

### Search only

- Bad, because it's never uniform.

## More Information

- Decided on 10 December 2026 (`2866830`, former decisions 49 and 50), after a request for a disallow-list so guests don't get their spouses, set by the hosts.
- Details: [product-rules.md](../product-rules.md), [data-model.md](../data-model.md).
