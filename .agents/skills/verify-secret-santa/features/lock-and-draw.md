# Lock and draw

When everyone's in, a host locks the party, which stops anyone joining, then draws names: one loop through everyone in the draw. Each person gets an email with a link, never a name, and their reveal page shows only who they're buying for. Hosts see everyone in the party, but nobody's recipient but their own.

## Sub-features

- `draw-lock` locks the party, so its status is `Locked` and joining stops.
- `draw-confirm` makes **Draw names** ask in a dialog first. **Not yet** changes nothing.
- `draw-run` draws names, so the status is `Drawn` and everyone in the draw gets an email.
- `draw-reveal` shows each person's own recipient at `/parties/<id>/recipient`, in `p.recipient`.
- `draw-private` keeps everyone else's recipient hidden: the draw email has no name, and the party page names nobody's recipient.
- `draw-unlock` lets a host unlock again before the draw.

## How to get to it (user POV)

- Party page → **Lock the party**, then **Draw names**, confirmed in the dialog. **Unlock the party** is there before the draw.
- The draw email's link to `/parties/<id>/recipient`.
- A guest's party page → **See who you're buying for**.

## Driving it with Playwright

Preconditions:

- A party with at least three people in the draw: the host plus two who joined (see `invite-and-join.md`). With two, each just gets the other.
- `partyPath` is its path, and `people` maps names to `Person`s, the host included.

- **Lock.** `page.getByRole('button', { name: 'Lock the party' }).click()`. `getByRole('definition').filter({ hasText: 'Locked' })` is visible.
- **Change your mind.** `getByRole('button', { name: 'Draw names' }).click()` opens `getByRole('dialog', { name: 'Draw names for <party name>?' })`. Click its **Not yet**, and the dialog is hidden and the status is still `Locked`.
- **Draw.** Open the dialog again and click its `getByRole('button', { name: 'Draw names' })`. `getByRole('definition').filter({ hasText: 'Drawn' })` is visible.
- **Emails.** For each person, `inbox.next(person.email, e => e.text.includes(\`${partyPath}/recipient\n\`))`. The email holds the link, and `expect(email.text).not.toContain(recipientName)`.
- **Reveal.** Each person opens `${partyPath}/recipient`. Read `(await page.locator('p.recipient').innerText()).trim()`. Nobody drew themselves, and following giver → recipient from the host goes through everyone once and back.
- **Privacy.** The host's party page has `locator('.recipient')` count 0, and no text `buying a gift for`. A guest's party page has the link **See who you're buying for**, and their recipient's name isn't on it.
- **Second view.** Reload the reveal pages. Each shows the same name.

## Gotchas

- Prove the loop from what each person sees on their own page. Never read `assignments`: `selectRows` refuses, and hard rule 2 says nobody sees a pairing but their own.
- Pairs the hosts kept apart (exclusions) must not draw each other. If too many are excluded, the draw is refused and says so.
- Someone left out of the draw (a ⋯ menu choice) gets no email and no recipient, but stays in the party.
- After the draw, someone leaving repairs the loop: whoever drew them takes over their recipient. That's a separate journey (`party.spec.ts` drives it).
- The dialog's button and the page's button share the name **Draw names**. Scope the second click to the dialog.
