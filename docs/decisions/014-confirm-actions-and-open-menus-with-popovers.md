---
title: Confirm actions and open menus with popovers
parent: Decisions
nav_order: 14
status: accepted
date: 2026-12-11
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Confirm actions and open menus with popovers

## Context and Problem Statement

Leaving a party, drawing names and deleting things need an "are you sure?" step, and later the header and the People list needed small dropdown menus. Pages carry no JavaScript, and the Content Security Policy allows none. How do we show confirmations and menus without scripts, and what happens in browsers that can't?

## Decision Drivers

- Nothing for the CSP to allow.
- It must work in in-app browsers (people open invites from chat and email apps).
- Older browsers must get something that works, not a dead button.
- Confirmations and menus should close on Esc or a click elsewhere.

## Considered Options

For confirmations:

- JavaScript's `confirm()`
- `<dialog>` opened with invoker commands
- The Popover API, falling back to a confirmation page

For menus:

- `<details>`
- A JavaScript dropdown
- A customisable `<select>` with `<button>` options
- Popovers anchored to their button

## Decision Outcome

Chosen option: "the Popover API, falling back to a page", for both, because it needs no JavaScript, so a strict CSP has nothing to allow, and `@supports selector(:popover-open)` lets older browsers get a page (or, for menus, the items inline) instead of a dead button.

- **Confirmations** (leave, draw, delete) are `<dialog popover>` elements. Browsers without the Popover API get a link to a confirmation page instead; CSS shows one or the other.
- **Menus** (`Menu`) are popovers anchored to their button. CSS anchor positioning (`position-area`) places them under the button without a per-menu `anchor-name`, which would need an inline style. Browsers without anchor positioning show the menu in the middle of the screen; ones without the Popover API show the items inline.
- Menus aren't `role="menu"`, which promises arrow-key handling that needs JavaScript.

### Consequences

- Good, because the strict CSP holds on every page with a confirmation or a menu.
- Good, because popovers close on Esc and a click elsewhere, for free.
- Good, because every confirmation still works without popovers, through its page.
- Bad, because each confirmation exists twice: the popover and its fallback page.
- Bad, because a popover isn't a true modal: the page behind stays reachable.

### Confirmation

The end-to-end tests open and close the confirmations and menus in Chromium, Firefox and WebKit, check that menus close on Esc or a click elsewhere and fit a phone screen, and follow the delete link without popovers to its page (`tests/e2e/confirmations.spec.ts`, `menus.spec.ts`, `phone.spec.ts`). `presentation/views/site-header.test.ts` checks the menus' contents.

## Pros and Cons of the Options

### JavaScript's `confirm()`

- Good, because it's one line.
- Bad, because it needs a nonce or a script file under the CSP, and it's unreliable in some in-app browsers.

### `<dialog>` with invoker commands

- Good, because it's a true modal.
- Bad, because it's newer, and CSS can't detect support for it, so there's no fallback.

### `<details>` for menus

- Bad, because it stays open: no light dismiss.

### A JavaScript dropdown

- Bad, because it needs a script under the CSP.

### A customisable `<select>` with `<button>` options

- Bad, because it's too new.

## More Information

- 8 December 2026: confirmations with popovers came with leaving a party (`43e93dd`, former decision 29). Before choosing, a JavaScript pop-up and `<dialog>` were both raised as alternatives. So was support in Chrome and Firefox on Windows and Android up to five years old: popovers work in every current browser, including iOS 17+ in-app browsers, and older ones get the page.
- 11 December 2026: the header bar and the People list's "⋯" menus, built the same way (`81dbbfa`, former decision 63).
- Related: [Allow scripts only by nonce on the pages that need them](019-allow-scripts-only-by-nonce-on-the-pages-that-need-them.md).
