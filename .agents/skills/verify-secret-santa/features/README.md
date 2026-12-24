# Secret Santa verification map

The maintained source for verifying what Secret Santa's users can do. Read this index before driving the app, then use the matching feature file as the recipe. How to launch, drive, capture and clean up is in `../SKILL.md`.

## Baseline

Every run starts from the same state (`tests/e2e/server.ts`):

- The app is at `http://localhost:8788`, with a fresh local D1 in `.wrangler/e2e/state`, console email (read through `inbox`) and a fake Turnstile.
- Two accounts exist:
  - the platform owner, **Pat Owner** (`owner@example.test`);
  - the organiser **Hana Host** (`hana-host@example.test`), saved login `.wrangler/e2e/host.json`, given to journeys as `host`.
- There are no parties.
- `scripts/doctor.sh` exits 0 before a run.

## Driving conventions

- Start each journey from the baseline. Make what it needs through the pages: a party with `createParty`, people with `newPerson`.
- Name parties with `unique()`, and never log `host` out: she's shared by every journey in a run.
- Use roles, accessible names, labels and text, as in the recipes. Keep quoted names exact, including emoji and curly quotes.
- Emails arrive after the response. Use `inbox.link`, `inbox.code` or `inbox.next`, which wait up to 10 seconds, never a fixed sleep.
- Each person's browser fails the journey on a blocked resource, a script error or a failed request.

## Proof and skip reporting

- Use `capture` after each action that changes something: the action and the state it led to.
- Show a change from a second view: reload, another page, or another person.
- Save the emails a journey depends on with `saveEmails`, and assert the emails that must not arrive.
- Prove a draw only through each person's own reveal page and emails, never through `assignments`.
- Report a path you couldn't reach with what you tried and the precondition that was missing. Don't report it as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 and one paragraph on what the user sees, then exactly four H2s, in this order:

1. `Sub-features` lists short IDs, with one line each.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with Playwright` starts with `Preconditions:`, then pairs each user action with the Playwright calls and the result to expect.
4. `Gotchas` lists the traps.

## Features

- [Log in](./log-in.md): sign-up by code (only with an invite or share link), log-in by magic link, and what a refresh and a wrong code do.
- [Create a party](./create-party.md): an organiser creates and edits a party.
- [Invite and join](./invite-and-join.md): invites by email, the share link, and approving people who ask to join.
- [Lock and draw](./lock-and-draw.md): lock, draw names, and each person sees only their own recipient.
- [Party messages](./party-messages.md): the host formats the reveal page note in the editor and adds fields, filled in per reader, then goes back to the default.

Not mapped yet: leaving a party after the draw, removing people, deleting a party, deleting an account, Platform → Organisers, and the overview. `tests/e2e/party.spec.ts` and `confirmations.spec.ts` drive most of them, so start from there. Google sign-in can't be driven, because no request may leave the machine.
