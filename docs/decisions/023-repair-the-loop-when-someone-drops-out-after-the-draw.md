---
title: Repair the loop when someone drops out after the draw
parent: Decisions
nav_order: 23
status: accepted
date: 2026-12-10
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Repair the loop when someone drops out after the draw

## Context and Problem Statement

After the draw, people still leave a party, get removed, or delete their account. Each leaves a gap in the loop: someone has nobody to buy for, and someone has nobody buying for them. Two people may drop out at the same moment, and the person taking over may be someone the leaver's recipient was excluded from ([Let hosts keep pairs from drawing each other](024-let-hosts-keep-pairs-from-drawing-each-other.md)). How is the loop repaired, by whom, and how do we keep it whole when drop-outs race?

## Decision Drivers

- One loop, changing as few people's recipients as possible, perhaps after gifts are bought.
- Nobody but the person affected should learn a new pairing.
- A loop of 2 isn't secret.
- Two drop-outs at once mustn't break the loop or leave 2 in it.
- The database should refuse a broken loop, whatever the app does.

## Considered Options

For the repair:

- Fix it by hand
- Block leaving or deleting an account after the draw
- Redraw everyone
- **The Santa takes over**: whoever drew the person who left gets their recipient

When only 2 would be left:

- Allow a two-person loop
- Refuse, and fix it by hand
- Cancel the draw

When the takeover breaks an exclusion:

- Ignore the exclusion
- Cancel straight away
- Reshuffle everyone
- Move one person (three new recipients)

For concurrency:

- Trust the app alone
- Compute the takeover in one SQL statement
- Plan in the app, enforce with triggers, and retry when stale

## Decision Outcome

Chosen options:

- "**The Santa takes over**", in one batch, because it keeps one loop and changes one person's recipient and nobody else's. That Santa learns one pairing (the leaver's), which matters little once they've gone.
- "**Cancel the draw**" when a drop-out would leave only 2: assignments deleted, the party back to `open`, and everyone left emailed. Back to open, not locked, because the hosts need to add people before drawing again.
- "**Move one person**" when the takeover breaks an exclusion: changing two recipients always splits the loop, so three is the smallest fix. If no single move works, the draw is cancelled.
- "**Plan, enforce, retry**" (`application/drop-out.ts`, migration `0004`): the plan is read first; triggers allow removing a drawn party's member only once their assignments are gone, and adding an assignment after the draw only to fill a gap with 3 or more still in it. If someone else dropped out in between, a trigger refuses part of the batch, nothing is written, and the app plans again, up to 3 times.

`drop-out.ts` is the only code that reads other people's assignments, which is why hard rule 2 was reworded ([Show each person only their own pairing](005-show-each-person-only-their-own-pairing.md)).

### Consequences

- Good, because leaving, removal and account deletion all work after the draw.
- Good, because almost every drop-out changes one person's recipient.
- Good, because the triggers keep the loop honest even if the app has a bug.
- Bad, because the Santa learns one extra pairing.
- Bad, because a small party can lose its draw, and the hosts must draw again.

### Confirmation

`features/membership/after-draw.test.ts` (including two people leaving at once), `infrastructure/data/draw-triggers.test.ts`, `features/draw/exclusions.test.ts` (repairs around an exclusion) and `domain/gift-loop.test.ts`; the end-to-end party story has a guest leave after the draw and checks that only their Santa's recipient changes.

## Pros and Cons of the Options

### Fixing by hand, or blocking leaving

- Bad, because hosts can't see the loop to fix it, and nobody can be trapped in a party or an account.

### Redrawing or reshuffling everyone

- Good, because it always works.
- Bad, because it changes everyone's recipient, possibly after gifts are bought.

### A two-person loop

- Bad, because each knows who has them.

### One SQL statement for the takeover

- Bad, because it collides with the assignments' primary key.

### Trusting the app alone

- Bad, because two drop-outs at once could each act on a stale picture.

## More Information

- 10 December 2026: "the Santa takes over" was chosen, and if only 2 would be left the draw is cancelled (`0afaaf0`, former decisions 45, 47 and 48). Migration `0004_santa-takes-over.sql` added the triggers; its comment still refers to "decision #45", which is the takeover here (applied migrations are never edited).
- 10 December 2026: repairing a takeover that breaks an exclusion (`2866830`, former decision 51), with exclusions.
- Details: [data-model.md](../data-model.md), [product-rules.md](../product-rules.md).
