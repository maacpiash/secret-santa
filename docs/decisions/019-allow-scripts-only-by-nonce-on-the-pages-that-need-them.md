---
title: Allow scripts only by nonce on the pages that need them
parent: Decisions
nav_order: 19
status: accepted
date: 2026-12-11
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Allow scripts only by nonce on the pages that need them

## Context and Problem Statement

Pages show names and messages other people wrote. The app was built with no JavaScript at all, so a Content Security Policy that allows no scripts would cost nothing and stop any injected one. Then three kinds of page came to need a script: the login form (Turnstile), the party form (showing the address emails will come from as you type), and the party message editor (Trix). How strict can the policy be everywhere, and how do those pages get their scripts without opening the rest?

## Decision Drivers

- An injected script must not run on any page.
- Editing the CSS must not break the policy.
- Static files shouldn't run the Worker.
- Pages showing other people's names and words should stay the strictest.
- Without JavaScript, every page must still work.

## Considered Options

For styles:

- An inline `<style>` with a hash
- A nonce on `<style>`
- A Hono route for the CSS
- `public/styles.css`, served by Workers static assets

For pages that need scripts:

- `script-src 'self'`: any script file from this site
- A host allowlist, such as `challenges.cloudflare.com`
- `'unsafe-inline'`
- A fresh nonce per response, on those pages only

For the address party emails come from, on the party form:

- No live address
- The domain beside the field
- The whole address under the field, kept up to date by a small inline script

## Decision Outcome

Chosen options: "`public/styles.css`", "a fresh nonce per response, on those pages only" and "the whole address under the field", because a same-site stylesheet needs no hash or nonce, and a nonce still blocks any injected script while letting exactly our scripts run.

The base policy (`STRICT` in `presentation/security-headers.ts`) has `script-src 'none'`, styles from this site, and `form-action` that allows `accounts.google.com`, since browsers check `form-action` on the redirect after a POST and the Google buttons POST to us first. Three pages set their own policy:

- **Login form** (`turnstileCsp`): Turnstile's script by nonce, plus `'strict-dynamic'` for what it loads, and its iframe. See [Guard the login email form with Turnstile and a daily cap](020-guard-the-login-email-form-with-turnstile-and-a-daily-cap.md).
- **New and edit party forms** (`inlineScriptCsp`): one small inline script by nonce, no `'strict-dynamic'`, that shows `name@domain` under the email name field as hosts type. It repeats `toEmailName`, since the server's code isn't sent to the browser, so the two change together. Without JavaScript the address is still right as of the page load.
- **Party message editor** (`editorCsp`): Trix and the editor's own script, both files from this site, by nonce; Trix's `<style>` elements by the same nonce (Trix reads it from a meta tag); and `connect-src 'self'`, so the editor can fetch its Preview (`POST …/preview`, which returns only the preview) into a modal without reloading; it can't send anything anywhere else. `trix.css` isn't used, because it draws icons with `data:` images that `img-src` would have to allow; our toolbar uses words, styled in `styles.css`.

### Consequences

- Good, because no page allows a script that isn't ours, and most allow none.
- Good, because CSS edits never touch the policy, and Cloudflare serves the stylesheet without running the Worker.
- Good, because hosts see where party emails will come from as they type.
- Bad, because `toEmailName` exists twice, in TypeScript and in the inline script, and must be changed together.
- Bad, because each new page with a script needs its own policy and a nonce threaded through.

### Confirmation

`presentation/security-headers.test.ts` checks the strict policy on every kind of response, and that the party form's inline script carries a nonce fresh for each response; `features/auth/login-turnstile.test.ts` covers the login page, and `features/parties/message-routes.test.ts` the editor. The end-to-end tests listen for `securitypolicyviolation` in every page and fail the test on any (`tests/e2e/people.ts`), so a script the policy blocks is caught in real browsers.

## Pros and Cons of the Options

### An inline `<style>` with a hash, or a nonce on `<style>`

- Bad, because hono/jsx escapes `>` inside `<style>`, every CSS edit needs a new hash, and the layout can't reach the request to get a nonce.

### A Hono route for the CSS

- Bad, because it runs the Worker and the session lookup for every stylesheet request.

### `script-src 'self'`

- Bad, because it allows any script this site serves, not just the one the page needs.

### A host allowlist

- Bad, because it lets any script on that host run.

### No live address, or the domain beside the field

- Good, because neither needs a script.
- Bad, because hosts don't see the address made from the party name while the field is blank, or the whole address as guests will.

### `style-src 'unsafe-inline'`, Trix from a CDN, or `img-src data:`

- Bad, because each loosens the policy for something we can do without.

## More Information

- 10 December 2026: the strict CSP (`a25fae3`, former decision 39), then Turnstile's nonce on the login page (`c09e6da`). The day before, it was decided to add Turnstile to the login page only and keep the strict CSP everywhere else.
- 10 December 2026: the live address on the party form (`54bf671`, former decision 53). It was asked for with "add small bits of JS if needed, or let me know if it would mess up CSP"; it narrowed the earlier rule that every page but login had no scripts.
- 11 December 2026: the message editor's policy (`c0386d4`, `7f1cdc2`, former decision 59), with the Preview in a modal.
- Details: [abuse-protection.md](../abuse-protection.md).
