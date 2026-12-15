---
title: Draw names into one secret loop
parent: Decisions
nav_order: 22
status: accepted
date: 2026-12-10
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Draw names into one secret loop

## Context and Problem Statement

Once hosts lock a party, the draw gives everyone one person to buy for. Pairings must stay secret from everyone but the giver ([Show each person only their own pairing](005-show-each-person-only-their-own-pairing.md)). Guests learn their recipient by email, and emails get forwarded, previewed on lock screens and read in shared inboxes. Hosts double-click, and two co-hosts may press the button at once. How big must a party be to draw, how does someone learn who they drew, and what happens when a draw is asked for twice?

## Decision Drivers

- Nobody may be able to work out who drew them.
- A pairing must not leak through an email, a notification or a glance at a screen.
- Features never import each other, so the read of the viewer's assignment must live in one feature.
- Double-clicks and simultaneous co-hosts are normal, not errors.

## Considered Options

For the smallest party:

- Two participants
- Three participants
- Four participants

For showing the recipient:

- The name in the draw email
- The name on the party page
- A link in the email to the recipient's own page

For a repeated lock, unlock or draw:

- An "already done" error
- Redirect back without logging or emailing again

## Decision Outcome

Chosen options:

- "**Three participants**" (`MIN_DRAW_PARTICIPANTS`), because with 2 each knows who drew them, and 3 is the smallest party where it stays a secret.
- "**A link to the recipient's own page**" (`/parties/:id/recipient`, `Cache-Control: no-store`), linked from the party page, because a forwarded email, a shared inbox or a notification preview gives nothing away, and opening the party doesn't show the name to someone nearby. It also keeps the read of the viewer's assignment in the draw feature, since the parties feature can't import it.
- "**Redirect back quietly**", because the guarded statements decide who won ([Enforce party rules with guarded SQL and triggers](006-enforce-party-rules-with-guarded-sql-and-triggers.md)), and the loser just sees the result.

The draw makes one loop through everyone, so nobody is in a closed pair or small circle that would hint at who has them.

### Consequences

- Good, because no email ever names a recipient.
- Good, because a double-click never sends emails twice.
- Bad, because a party of 2 can't draw.
- Bad, because guests click once more to see their recipient.

### Confirmation

`features/draw/run-draw.test.ts`, `lock-party.test.ts`, `get-my-recipient.test.ts`, `routes.test.ts` and `domain/gift-loop.test.ts`; the end-to-end party story (`tests/e2e/party.spec.ts`) follows each guest's draw email to their recipient page, and checks that the draw is one loop of everyone and that nobody sees anyone else's recipient.

## Pros and Cons of the Options

### Two or four participants

- Bad, because with 2 the pairing isn't secret, and 4 refuses a party of 3 for no gain.

### The name in the email, or on the party page

- Good, because it's one step fewer.
- Bad, because emails are forwarded and previewed, and the party page is opened in front of others.

### An "already done" error

- Bad, because it treats something normal as a failure.

## More Information

- Decided on 10 December 2026 when the draw was documented (`0afaaf0`, former decisions 43, 44 and 46). Former decision 44 was refined later that day (`2866830`).
- What happens after the draw: [Repair the loop when someone drops out after the draw](023-repair-the-loop-when-someone-drops-out-after-the-draw.md), [Let hosts keep pairs from drawing each other](024-let-hosts-keep-pairs-from-drawing-each-other.md).
- Details: [product-rules.md](../product-rules.md).
