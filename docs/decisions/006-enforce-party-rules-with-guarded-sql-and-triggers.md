---
title: Enforce party rules with guarded SQL and triggers
parent: Decisions
nav_order: 6
status: accepted
date: 2026-12-08
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Enforce party rules with guarded SQL and triggers

## Context and Problem Statement

A party moves from open to locked to drawn, and some changes are only allowed in some states: nobody joins a locked party, a party keeps at least one host, a draw happens once. Two co-hosts can click at the same moment, and a request can race another. How do we make sure these rules hold?

## Decision Drivers

- The rules must hold even when two requests race, or a use case has a bug.
- The setup should stay small: one D1 database, one Worker.
- Check-then-write in the app is not safe under concurrency.

## Considered Options

- Checks in the app only
- A Durable Object per party, to run its changes one at a time
- D1 with guarded SQL statements (and `db.batch()`) for state changes, and database triggers as a backstop

## Decision Outcome

Chosen option: "D1 with guarded statements and triggers as a backstop", because SQLite applies each statement atomically and `db.batch()` is a transaction, which is enough at this scale, and triggers keep the rules true whatever the app does.

- State changes are single statements whose `WHERE` carries the rule (for example, lock only `WHERE status = 'open'` and nobody is pending), or batches.
- Triggers refuse what must never happen (for example, removing the last owner, or joining a locked party).
- This is AGENTS.md hard rule 8: join, lock and draw use guarded SQL or `db.batch()`, never check-then-write.

### Consequences

- Good, because two co-hosts locking or drawing at once can't both win.
- Good, because a bug in a use case can't break the rules the triggers guard.
- Bad, because rules live in two places, the app and the triggers, and must be changed together.
- Bad, because the trigger SQL needs its own tests.
- Neutral, because a Durable Object per party is still an option if D1's guarantees ever aren't enough.

### Confirmation

Concurrency tests fire two requests at once and expect exactly one to win: two locks (`lock-party.test.ts`), joining while an owner locks (`join-via-link.test.ts`), two draws and an unlock racing the draw (`run-draw.test.ts`), two drop-outs at once (`membership/after-draw.test.ts`). Each trigger and `CHECK` has tests for the valid and the invalid case (`infrastructure/data/draw-triggers.test.ts` and the data model checks in [testing.md](../testing.md)).

## Pros and Cons of the Options

### Checks in the app only

- Good, because every rule is in one place, in TypeScript.
- Bad, because two racing requests can both pass a check before either writes.

### A Durable Object per party from day one

- Good, because it serialises everything that happens to a party.
- Bad, because it's another moving part, with its own storage and deployment, for a problem D1's atomic statements already solve at this scale.

## More Information

- Decided on 8 December 2026 when the project was set up (`dd67e2c`, former decisions 11 and 12). The triggers are in migration `0001_database-invariants.sql`; the draw's own triggers came later (`0004`, `0006`).
- Details: [data-model.md](../data-model.md).
