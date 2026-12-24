# Create a party

An organiser creates a party with a name, and optionally a budget per gift and a swap date, and lands on its page as its owner. They can edit those details later from the party page.

## Sub-features

- `party-create` creates a party from the form and lands on `/parties/<id>`, with the owner in its people.
- `party-details` shows the budget (`$25`) and swap date (`Thu 24 December 2026`) on the party page.
- `party-edit` changes the details from **Edit details** (after the draw, **Change budget or swap date**, which allows only those two).
- `party-listed` shows the party on the host's home page.

## How to get to it (user POV)

- The **Create a party** link on the home page (`/`), shown to organisers and the platform owner.
- `/parties/new` directly.
- **Edit details** on the party page, for owners, which goes to `/parties/<id>/edit` (heading `Edit party`). After the draw it's **Change budget or swap date**.

## Driving it with Playwright

Preconditions:

- Baseline state. `host` is on her home page, `Hi Hana Host 👋`.
- `name = unique('Office party')`.

- **Open the form.** `page.getByRole('link', { name: 'Create a party' }).click()`. The page is `/parties/new`, with `getByLabel('Party name', { exact: true })`.
- **Fill it in.** `getByLabel('Party name', { exact: true }).fill(name)`, `getByLabel('Budget per gift').fill('25')` and `getByLabel('Swap date').fill('2026-12-24')`.
- **Create.** `getByRole('button', { name: 'Create party' }).click()`. The heading (level 1) is `name`, the URL matches `/^\/parties\/[^/]+$/`, and `getByRole('definition').filter({ hasText: '$25' })` is visible.
- **Second view.** `page.goto('/')` shows a link containing `name`. `selectRows('party', "SELECT name, status FROM parties WHERE name = '<name>'")` gives one row with status `open`.
- **Edit.** On the party page, click `getByRole('link', { name: 'Edit details' })`. The heading is `Edit party`. Change `getByLabel('Budget per gift')` and click `getByRole('button', { name: 'Save' })`. The party page shows the new budget after a reload.

## Gotchas

- `newPerson` accounts are plain users: `/parties/new` isn't open to them. Use `host` to create parties.
- Party names aren't unique in the database, but journeys sharing `host` rely on `unique()` to find their own.
- The swap date input takes `YYYY-MM-DD`. The page shows it formatted, so assert the shown text, not the value you typed.
- `createParty(host, name)` (fixtures) is the shortcut when the party is only setup for another feature.
