---
title: Let hosts write party messages in a rich-text editor
parent: Decisions
nav_order: 26
status: accepted
date: 2026-12-11
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Let hosts write party messages in a rich-text editor

## Context and Problem Statement

Hosts asked to write the invite email, the draw email and a note on the reveal page in their own words and language. Most hosts aren't technical. What hosts write goes in front of guests, in emails and pages, so it can't be allowed to carry a script, a tracking image or a form, or to drop what keeps people safe. It also can't reveal a pairing. How do hosts write messages, how is what they write made safe, and how do they check it before it goes out?

## Decision Drivers

- Non-technical hosts, so what they see is what guests get.
- Nothing the browser sends is trusted.
- workerd has no DOM.
- The link, who an invite is for and until when, and the fallback link stay the app's.
- No email names a recipient ([Draw names into one secret loop](022-draw-names-into-one-secret-loop.md)), and previews can't reveal a pairing.
- Test emails are real sends from the party's address, against the sending quota.

## Considered Options

For writing:

- Markdown
- Hosts edit the whole email
- A WYSIWYG editor (Trix, vendored), cleaned on the server to a small allowlist, inside a frame the app keeps

For cleaning:

- A sanitiser library such as DOMPurify
- HTMLRewriter to split tags and text, and our own tree builder

For filling in names:

- Free-form fields
- `{{name}}` placeholders, allowed per message

For test emails:

- The per-minute invite limiter
- No cap
- 10 an hour per host, counted in D1

## Decision Outcome

Chosen options: "Trix inside a frame the app keeps", "HTMLRewriter and our own tree builder", "`{{name}}` placeholders" and "10 test emails an hour", because:

- Trix writes simple, predictable HTML and keeps placeholders as chips, and hosts don't have to learn a syntax;
- our tree builder keeps paragraphs (stored as `<p>`, whatever Trix wrote), one heading level, bold, italics, https links and lists, so a host can't put a script, a tracking image or a form in front of guests; links get `rel="noopener noreferrer nofollow"` when sent;
- one placeholder spelling works in the subject, the button and the body; they're filled in after cleaning, as escaped text, never inside a link, and only those allowed for that message, whatever is stored, so `{{recipient_name}}` only ever reaches the reveal page; one without a value (no budget yet) comes out empty;
- previews and test emails use the host's own name and a made-up recipient;
- the rate-limit binding only counts up to a minute, so the hourly cap is a guarded insert in `message_test_sends`, like the login-email cap.

Details that followed:

- Messages are stored in `party_messages`, and cleaned and rendered by `infrastructure/content/`. They're edited on their own page, `/parties/:id/messages`. Preview opens in a modal over the editor; without JavaScript, a plain text box and a full-page preview still work. The editor's CSP is in [Allow scripts only by nonce on the pages that need them](019-allow-scripts-only-by-nonce-on-the-pages-that-need-them.md).
- The one heading level is `<h2>`, under the page's own `<h1>`; any pasted `<h1>`–`<h6>` becomes one.
- When hosts have written a reveal note, the reveal page shows the note in place of the default card, so the note says who the guest is buying for (with `{{recipient_name}}`), and the budget and date if hosts want them.

### Consequences

- Good, because hosts write in their own words and language, with formatting.
- Good, because whatever the browser sends, guests get only the allowlist.
- Good, because a message can't remove the invite link or reveal a pairing in an email.
- Bad, because Trix is vendored and must be updated by hand (`scripts/vendor-trix.ts`).
- Bad, because a reveal note that forgets `{{recipient_name}}` leaves guests without their recipient's name; that's the hosts' choice to make.

### Confirmation

`infrastructure/content/sanitise.test.ts` and `render.test.ts`, `domain/party-messages.test.ts`, `features/parties/party-messages.test.ts` and `message-routes.test.ts`; the end-to-end tests write a reveal note in Trix in real browsers.

## Pros and Cons of the Options

### Markdown

- Bad, because hosts would have to learn it.

### Editing the whole email

- Bad, because a message could drop the link, or who the invite is for and until when.

### DOMPurify

- Bad, because it needs a DOM, which workerd doesn't have.

### Free-form fields

- Bad, because each field is another form input, where one spelling works everywhere.

### A recipient placeholder in emails

- Bad, because emails are forwarded and previewed.

### The per-minute limiter, or no cap

- Bad, because each test is a real send against the quota, and a minute's limit allows hundreds an hour.

## More Information

- 11 December 2026: custom party messages (`c0386d4`, `7f1cdc2`, former decisions 57, 58 and 60; the editor page's CSP, former decision 59, is in [Allow scripts only by nonce on the pages that need them](019-allow-scripts-only-by-nonce-on-the-pages-that-need-them.md)). Hosts' wishes along the way: give the editor its own page, limit test emails to 10 an hour, add an inviter's name placeholder, keep the app's frame non-editable, and open Preview as a modal.
- 11 December 2026: the reveal page shows only the hosts' note when there is one (`6ab6dc4`, `4d60b11`).
- 11 December 2026: headings, one level, as `<h2>` (`2bfd53c`), after asking whether hosts need `<h1>`–`<h6>`.
- Details: [product-rules.md](../product-rules.md#custom-party-messages).
