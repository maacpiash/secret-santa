# Party messages

Hosts can rewrite the party's messages: the emails and the note on the reveal page. They write in a rich-text editor (Trix, loaded only on that page) with fields, such as the guest's name and the recipient's name, that are filled in for each reader. Without the script, the editor is a plain text box.

## Sub-features

- `messages-list` lists the party's messages under **Party messages**, each with a link to its editor.
- `messages-edit` uses the editor (`trix-editor`) for bold, italics, links, lists and one heading.
- `messages-fields` inserts fields from **Insert field ▾**, or by typing `{{`.
- `messages-save` saves the message, after which the status reads `Saved. It's used from now on.`
- `messages-shown` fills in the reveal page note per reader, with their own name and their own recipient only.
- `messages-reset` sets a message back to the default.

## How to get to it (user POV)

- Party page → **Party messages** → a message, such as **Note on the reveal page** (owners).
- The reveal page, `/parties/<id>/recipient`, for everyone after the draw.

## Driving it with Playwright

Preconditions:

- To see `messages-shown`: a drawn party (see `lock-and-draw.md`), with `drew` mapping each name to the recipient read from their own reveal page.
- The host is on the party page.

- **Open the editor.** `page.getByRole('link', { name: 'Party messages' }).click()`, then `getByRole('link', { name: /Note on the reveal page/ }).click()`. `locator('trix-editor')` is visible, which means the script ran and replaced the plain text box.
- **Write with fields.** `locator('trix-editor').click()`, then `page.keyboard.type('Ho ho ho, ')`. Click `getByRole('button', { name: 'Insert field ▾' })`, then `getByRole('menuitem', { name: "Guest's name" })`. Type `'! This year you give to '`, insert `Recipient's name`, and type `'.'`.
- **Format.** The toolbar buttons are named by their letters (`B`, `I`), so use their titles: `getByTitle('Heading')`, `'Bold'`, `'Italic'`, `'Bulleted list'`, `'Numbered list'` and `'Link'`. Click a button before typing to turn a format on, and again after to turn it off. Enter ends a heading. In a list, Enter on an empty item ends the list. For a link, select the words with `Shift+ArrowLeft`, click `getByTitle('Link')`, fill `getByLabel('Link address')`, then click `locator('[data-trix-dialog="href"]').getByRole('button', { name: 'Link', exact: true })`, since **Unlink** matches `Link` otherwise. `selectRows` on `party_messages.body_html` shows `<h2>`, `<strong>`, `<em>`, `<ul><li>` and `<a href=…>`, and the reveal page shows the same.
- **Type a field.** Type `{{` and part of its name, such as `{{guest` or `{{rec`. `getByRole('listbox', { name: 'Fields' }).getByRole('option')` lists only the matching fields. Enter or Tab puts the first one in as a chip, and the list closes.
- **Save.** `getByRole('button', { name: 'Save' }).click()`. `getByRole('status')` reads `Saved. It's used from now on.`
- **Second view, per reader.** Each person opens `${partyPath}/recipient`. `getByRole('main')` contains `Ho ho ho, <their name>! This year you give to <their recipient>.`, and no other recipient's name.
- **Reset.** On the editor of a saved message, click `getByRole('button', { name: 'Go back to the default' })`. The dialog `Go back to the default note on the reveal page?` opens. **Keep mine** closes it and changes nothing. Its own **Go back to the default** button makes the status read `Back to the default.` and deletes the message's `party_messages` row. **Party messages** then says `None yet`, and the reveal page goes back to `You're buying a gift for` with `p.recipient`.
- **Proof.** `capture` the editor after saving, and each reader's reveal page.

## Gotchas

- Take screenshots only through `capture`, never with a bare `page.screenshot()`. By default Playwright hides the text cursor by setting an inline `caret-color` style on every editable element, field chips included. Trix then re-reads its HTML with that style in it, so the editor's security policy blocks it and the journey fails. The re-read can also move what's typed next: once a link landed on `ist` instead of `wish list`, and once a stray line break appeared. `capture` passes `caret: 'initial'` to avoid this.
- A custom reveal note replaces the whole card, including `p.recipient`. Read each person's recipient before saving the note.

- The editor page is the only one that allows scripts (by nonce). A blocked script there fails the journey, because each browser reports anything the security policy blocks.
- `Guest's name` and `Recipient's name` use a straight apostrophe in the menu.
- Some messages can only be edited while the party is in certain states. A locked-out editor says why: check that text instead of forcing a save.
- The **Save** button only saves. Preview opens a dialog (`dialog.preview-dialog`), which is a different flow.
