# Log in

Someone enters their email on the login page. An address with an account gets a one-time login link by email. A new address gets a 6-digit code and enters it with their name, in the same browser. The code is only sent if this browser has opened a live invite or share link; anyone else sees the same page, but no email comes. Both answers are reached by redirect, so a refresh repeats nothing.

## Sub-features

- `login-link` sends an existing account a login link. `/login/sent` names the address, and the link logs them in after a **Continue** button.
- `login-code` sends a new address with an open invite a code. `/login/code` asks for the code and a name, and creates the account.
- `login-stranger` shows a new address with no invite the same code page, and sends no email.
- `login-refresh` reloads `/login/sent` or `/login/code` without sending another email.
- `login-wrong-code` sends a wrong or incomplete code back to the code page with a message, without making a new code.

## How to get to it (user POV)

- Open `/` or any page that needs a login while logged out, which goes to `/login?next=…`.
- Open an invite link (`/i/…`) or share link (`/p/…`), then **Log in or sign up to accept** or **Log in or sign up to join**.
- Open the login link from the email, which goes to `/auth/continue?token=…`.

## Driving it with Playwright

Preconditions:

- Baseline state. For `login-code`, a party with an invite for the person's address (see `invite-and-join.md`), or a share link they've opened.
- `person = await newPerson('Ann')`, logged out, with `person.page` on the app.

- **Ask for a link (existing account).** Use the platform owner: `newPerson('Pat Owner', { email: 'owner@example.test' })`. Then `page.goto('/login')`, `getByLabel('Email').fill(email)`, wait for `locator('input[name="cf-turnstile-response"]')` to have count 1, and `getByRole('button', { name: 'Continue', exact: true }).click()`. The page is `/login/sent`, with heading `Check your email` and the text `We've sent a login link to owner@example.test`.
- **Refresh it.** `page.reload()`. The same text shows, and `allEmails()` (from `tests/e2e/inbox`) counts no new email to that address.
- **Use the link.** `page.goto(await inbox.link(email, /^\/auth\/continue$/))` shows only a **Continue** button. Opening the link alone doesn't log anyone in. Click `getByRole('button', { name: 'Continue', exact: true })`, and the banner shows `Logged in as Pat Owner`.
- **Sign up by code.** After opening an invite, `person.logIn()` does the whole thing: a code for a new account, then the banner shows `Logged in as Ann`. By hand: after **Continue**, the page is `/login/code?next=…`, with `getByLabel('Code')` and `getByLabel('Your name')`, filled from `inbox.code(email)`.
- **Wrong code.** On the code page, fill `Code` with a 6-digit code that isn't the emailed one, fill a name, and press **Continue**. The page is `/login/code?error=wrong…`, showing `That code didn't work.` Reloading it shows the same and spends no try.
- **Stranger.** A fresh `newPerson` with no invite enters their address. The code page shows exactly as for `login-code`, but `inbox.code(email)` times out: no email is sent. Expect that timeout (`await expect(inbox.code(email)).rejects.toThrow()`); it's the proof.

## Gotchas

- The link page and the code page share the heading `Check your email`: tell them apart by `getByLabel('Code')`.
- **Continue** stays useless until the Turnstile stand-in has added its hidden field. Wait for `input[name="cf-turnstile-response"]` as `Person.logIn` does.
- Login emails are capped at 3 a minute and 5 a day per address, and per-IP limits apply too. Use a fresh `newPerson` per attempt rather than retrying one address.
- A code only works in the browser that asked for it (the `code_for` cookie). Entering it in another person's browser is refused by design.
- `owner@example.test` is the only address that becomes the platform owner. Don't log in as Hana Host here: she's shared, and logging her in again elsewhere is fine, but logging her out isn't.
