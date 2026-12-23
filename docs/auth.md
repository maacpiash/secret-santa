# Authentication

Better Auth 1.7 with the **email OTP** and **magic link** plugins, plus **Google**. Our own routes sit in front of the parts that need custom behaviour.

## Files

| File | Role |
|---|---|
| `src/infrastructure/auth/options.ts` | `createAuthOptions(senders)`: settings that don't need `env`; shared with the CLI |
| `src/infrastructure/auth/create-auth.ts` | `createAuth(env, { ctx, mailer, canSignUp })`: per-request instance; platform owner rule; sign-up hook |
| `scripts/auth-cli.ts` | Used only by `bun run auth:generate` |
| `src/presentation/cookies.ts` | Our signed cookies: code-to-browser binding, where the login link went, join context, a share link just made |
| `src/features/auth/start-login.ts` | Email → magic link or code |
| `src/features/auth/sign-up-eligibility.ts` | Who may create an account |
| `src/features/auth/sign-up-policy.ts` | Reads the join cookie and calls the eligibility check; plugged in by `src/index.tsx` |
| `src/features/auth/google-account.ts` | The user's linked Google account (for the account page) |
| `src/features/auth/delete-account.ts` | Deleting your own account, and the preview the confirmation shows |
| `src/features/auth/routes.tsx`, `views.tsx` | Login routes and pages; the account page (`/account`) |

## Flows

### One email box

`POST /login` with an email:

| Situation | What happens | Page shown |
|---|---|---|
| Account exists | Magic link emailed; `link_sent_to` cookie set | "We've sent a login link" (`/login/sent`) |
| New + allowed to sign up | 6-digit code emailed; `code_for` cookie set | "Enter your code" + name (`/login/code`) |
| New + not allowed | Nothing sent; `code_for` cookie set | "Enter your code" + name (identical) |
| New + this browser opened a live invite for **another** address | Nothing sent, nothing counted | The login form again: "Your invite is for x@…" |

The two "New" rows look the same on purpose, so the form can't be used to probe who's allowed in. The last row is the exception (`find-invite-mismatch.ts`): the invite page already showed this browser the invited address, so naming it gives nothing away, and without it they'd wait for a code that never comes. It's checked after Turnstile and before both per-address limits.

### New account: code, tied to the browser

1. `POST /login` sets the signed `code_for` cookie (email, 5 minutes) and redirects (`303`) to `GET /login/code?next=…`, which names the address from that cookie. Without the cookie (expired, or another browser) it goes back to the login form, saying why.
2. `POST /login/verify` with `email`, `otp`, `name`: refused unless `code_for` matches the email. A malformed entry or a wrong code redirects back to `/login/code?error=…`. Otherwise it calls `auth.api.signInEmailOTP` server-side, forwards Better Auth's session cookie, and redirects (`303`) to `next`.

**Why:** if a friend mistypes their address, a stranger receives the code. Without this browser's cookie, the stranger can't use it. A link would let them in with one click. The code email deliberately contains no link.

Codes: 6 digits, 5 minutes, **3 wrong attempts** cancel the code, stored hashed. The form accepts `493 817`, `493-817` and full-width digits (`readCode` in `features/auth/code-form.ts`); the name is put on one line and cut to 60 characters (`readName`). Digits rather than letters, so phones show a number pad and can autofill the code.

### Existing account: magic link

1. `POST /login` sets the signed `link_sent_to` cookie (email, 5 minutes, cleared on logging in) and redirects (`303`) to `GET /login/sent`, which names the address from it.
2. Email contains `${BETTER_AUTH_URL}/auth/continue?token=…&next=…` (not Better Auth's own verify URL). `next` is the login form's `next`, passed to Better Auth as `callbackURL` and read back in `sendMagicLink`, so someone who opened a share link returns to it.
3. `GET /auth/continue` only shows a **Continue** button.
4. `POST /auth/continue` calls `auth.api.magicLinkVerify` server-side, forwards the session cookie, and redirects to `safeNext(next)`.

**Why:** email security scanners (e.g. Outlook Safe Links) open links to check them. If a GET used up the token, the scanner would log in and the real user would get an error. Links: 15 minutes, single use, hashed, and **can't create accounts** (`disableSignUp: true`).

### Google

- `POST /auth/google` → `auth.api.signInSocial` → `303` to Google (`prompt=select_account`). Better Auth handles the callback at `/api/auth/callback/google`.
- Account linking is on, without `trustedProviders`: a Google sign-in whose email matches an existing user is linked to that user only when Google says the address is verified (`email_verified`) and the user's own email is verified (Better Auth's `requireLocalEmailVerified`, on by default). Listing Google as trusted would skip the first check.
- The `user.create` hook refuses any new account whose email isn't verified, so an unverified Google address can't sign up, not even with a share link.
- On a refused sign-up, Better Auth redirects to `/login?error=google&next=…` (so logging in another way still returns to the invite or link), which shows an explanation: how to link Google from an existing account, or, when this browser opened a live invite, which address the invite is for.

### Linking Google with a different address

For someone whose account uses one address (say a work email) who also wants to log in with a Google account on another (a Gmail):

1. Log in with the email, open **Your account** (`/account`, linked from the home page), press **Link a Google account**.
2. `POST /account/google` → `auth.api.linkSocialAccount` → Google. On the way back, Better Auth checks the session that started the link is still live, and refuses:
   - a Google account already linked to another user (`?error=account_already_linked_to_different_user`);
   - a Google account whose address is **another user's email** (`?error=google_email_has_account`; our `user.validateUserInfo` in `create-auth.ts`). Otherwise that address would open one account through Google and another through the email box. The fix is to delete the other account first.
3. From then on, **Continue with Google** opens the same account: Better Auth looks the Google account up by its id (`account.account_id`, Google's `sub`) **before** comparing emails.

The account's email doesn't change; linking never creates a user, so the sign-up gate isn't involved. Settings in `options.ts`: `allowDifferentEmails: true` (needed for step 3) and `allowUnlinkingAll: true` (email logins have no `account` row, so Google is often the only one; the email still works after unlinking). **Unlink Google** (`POST /account/google/unlink`) needs a session from the last day (Better Auth's `freshAge`); otherwise the page asks the user to log in again.

Better Auth's `/link-social` is in `disabledPaths`: its ID-token variant skips `validateUserInfo`. Our route calls it server-side.

Not covered: someone who signed up **with Google** and wants to log in with a different email box address. Their account's email is the Gmail; that needs a change-email flow.
- Two Google OAuth clients, each with one redirect URI: production's has only `https://santa.ahadchowdhury.com/api/auth/callback/google` (its id and secret are Wrangler secrets); the dev client has only `http://localhost:8787/api/auth/callback/google` (its id and secret are in `.env`). A leaked dev secret can't complete a sign-in on production.

### Logout

`POST /logout` → `auth.api.signOut` → `303 /login`.

## The sign-up gate

Every new account (code **or** Google) passes through Better Auth's `databaseHooks.user.create.before` in `create-auth.ts`:

1. Lowercase the email.
2. If `emailVerified` and the email equals `PLATFORM_OWNER_EMAIL` → allow with `role: 'admin'`.
3. Otherwise call `canSignUp({ email, headers })`; if `false`, return `false` and Better Auth cancels the sign-up.
4. Otherwise allow with `role: 'user'`.

`canSignUp` is `signUpPolicy` from the auth feature. It reads the **join cookie** from the request headers and calls `isEligibleToSignUp`:

- `{ kind: 'link', token }` → a party with that `join_token_hash` exists and is `open`.
- `{ kind: 'invite', token }` → a live invite (not accepted, revoked or expired) with that `token_hash`, sent to **this exact email**; for party invites, the party is `open`.

The check runs inside the hook (not just in our routes) so it also covers Google sign-ins, which never pass through our routes. `startLogin` runs the same check earlier only to decide whether to send a code.

The **join cookie** is set by the share-link and invite pages (`setJoinContext`) when someone opens `/p/<token>`, `/i/<token>` (party invite) or `/o/<token>` (organiser invite). Those pages belong to the membership, invites and platform features.

## Cookies

| Cookie | Set by | Contents | Lifetime |
|---|---|---|---|
| Better Auth session (`…session_token`) | Better Auth | Session token | 30 days, refreshed daily |
| `code_for` | `POST /login` | Email the code was requested for | 5 minutes |
| `join` | `/p/<token>`, `/i/<token>`, `/o/<token>` | `JoinContext` JSON | 24 hours |
| OAuth state | Better Auth | Google flow state | Short |

Our cookies are **signed** with `COOKIE_SECRET` (separate from `BETTER_AUTH_SECRET`), `HttpOnly`, `SameSite=Lax`. On https they use the `__Host-` prefix (Secure, `Path=/`, no `Domain`), so only `santa.ahadchowdhury.com` itself can set or read them; on `http://localhost` they use plain names.

## Deleting your account

`/account` has **Delete my account**, confirmed in a popover (or `/account/delete` without the Popover API) by typing `DELETE`. `POST /account/delete` needs a login from the last day (like unlinking) and refuses the platform owner. `deleteAccount` runs one `db.batch()`; what it removes is in [product-rules.md](product-rules.md#deleting-an-account). Then `signOut` clears the cookie and `/login?deleted=1` says it's done.

## Better Auth's HTTP endpoints

`src/index.tsx` routes only **`/api/auth/callback/google`** to Better Auth's handler (Google sign-in and linking come back there). Every other `/api/auth/*` path is a 404: our routes call `auth.api.*` on the server, so nothing else needs to be reachable, and endpoints that a Better Auth update adds or renames stay closed. (1.7 had added `/email-otp/request-password-reset`, which emailed a code to any account, and `/update-user` set a name of any length or content.) OAuth errors without an error URL of their own go to `onAPIError.errorURL`, `/login?error=google`, because Better Auth's `/api/auth/error` isn't routed.

As a second layer, `options.ts` → `disabledPaths` lists the endpoints that would hurt most if they were ever routed again. These return **404** over HTTP, but `auth.api.*` calls on the server still work:

```
/email-otp/send-verification-otp   /email-otp/check-verification-otp
/email-otp/verify-email            /sign-in/email-otp
/forget-password/email-otp         /email-otp/reset-password
/magic-link/verify                 /link-social
/email-otp/request-password-reset  /update-user
/sign-in/magic-link
```

Don't remove entries: each one would let a client skip the browser binding, the scanner-safe continue page, or (`/link-social`) the check that a linked Google address isn't another account's email.

## Roles and the platform owner

- `user.role` is a Better Auth `additionalFields` entry with **`input: false`**, so no request can set it. (Verified: a sign-up sending `role: "admin"` gets `user`.)
- Exactly one `admin`, enforced by a partial unique index. Changing `PLATFORM_OWNER_EMAIL` later doesn't create a second admin; that sign-up fails loudly.
- Removing an address from `PLATFORM_OWNER_EMAIL` doesn't demote the account; change the role in D1 if ever needed.
- Organisers are made through organiser invites, and the platform owner can make them `user` again (`features/platform/`, [product-rules.md](product-rules.md#organiser-invite-otoken)). Both change `user.role` directly in D1; the session reads the user afresh on each request, so the change applies on the next page load.

## Rate limiting and bots

- **Workers Rate Limiting bindings** (`ratelimits` in `wrangler.jsonc`, used in `presentation/rate-limit.tsx`):
  - `AUTH_IP_LIMITER`: 10 POSTs a minute per IP (`cf-connecting-ip`) across `/login`, `/login/verify`, `/auth/continue` and `/auth/google`.
  - `LOGIN_EMAIL_LIMITER`: 3 login emails a minute per address, whoever asks, so nobody can flood a friend's inbox.
  - `INVITE_LIMITER`: 5 invite sends or resends a minute per host.
  - Over the limit → `429` with `Retry-After: 60`. If a limiter errors, the request is refused (fails closed).
  - Cloudflare counts per location and roughly: these stop floods, not every extra request. The exact defence against guessing a code is Better Auth's 3 tries per code. For longer periods, see the daily cap below.
- **Daily cap per address** (`claimLoginEmail` in `features/auth/login-email-cap.ts`): **5 login emails a day** per address, codes and magic links together, kept in D1 (`login_email_requests`) because the binding counts a minute at most.
  - It bounds code guessing for an address that hasn't signed up yet: 5 codes × 3 tries = 15 guesses a day against 1,000,000 codes, about 0.5% over a year of trying. It also caps what a stranger can send to a friend's inbox.
  - Counted after the bot check and the per-minute limit, **whether or not an email goes out**, so hitting it doesn't reveal whether an address has an account or an invite. Over the cap: `429`, "Try again tomorrow, or continue with Google."
  - One `db.batch()`: delete rows older than a day, then a guarded `INSERT … SELECT … WHERE count < 5`, so concurrent requests can't pass the cap. Only a SHA-256 of the address is stored.
  - The trade-off: someone solving Turnstile 5 times can use up an address's emails for a day. Google login still works.
- Better Auth's built-in rate limiter is **off**: it only turns on when `NODE_ENV` is `production`, which nothing sets in the Worker, and it never applies to `auth.api.*` calls. Better Auth reads the client IP from `cf-connecting-ip` (`advanced.ipAddress`), not the default `X-Forwarded-For`.
- Tests run with very high limits (`vitest.config.ts`), because every test request comes from the same "IP"; `rate-limit.test.ts` checks the limits with stand-in limiters.
- **Turnstile** on the login email form (`POST /login`), the only form that emails someone who isn't logged in:
  - The widget (`data-action="login"`) sits in the form and fills in `cf-turnstile-response`. `POST /login` sends it to siteverify (`infrastructure/security/turnstile.ts`) with `cf-connecting-ip`, and goes on only if the answer is `success`, `action: "login"` and the hostname of `BETTER_AUTH_URL`, so production never accepts a token solved on localhost.
  - Order in `POST /login`: email format, then Turnstile, then the per-address limit, so a bot without a token can't use up someone's login emails. A refusal is a `403` with the form again.
  - Fails closed: no token, a refusal, an error, a non-JSON answer or a 10-second timeout all refuse the login. Refusals are logged with Turnstile's error codes, never the token.
  - Not on the code form (3 tries per code, and each code needs a `POST /login`), the magic-link Continue page (unguessable tokens), Google (Google checks bots), or anything behind a login.
  - Email login needs JavaScript; a `<noscript>` line says so.
  - Every response that shows the form goes through `loginPage()` in `routes.tsx`, which sets `turnstileCsp(nonce)`: Turnstile's script by a fresh nonce plus `'strict-dynamic'`, and its iframe. Apart from the new/edit party form (its own inline script, by nonce), every other response gets the strict policy, with no scripts (`presentation/security-headers.ts`).
  - One widget serves production and localhost; `TURNSTILE_SITE_KEY` is a var, `TURNSTILE_SECRET` a secret. Tests fake siteverify (`fakeSiteverify` in `tests/fixtures.ts`).

## Email

`Mailer` interface in `src/infrastructure/email/index.ts`. `consoleMailer` prints to the `bun run dev` terminal. Emails are sent with `ctx.waitUntil` **after** the response, so response time doesn't reveal whether anything was sent. Production sends through Cloudflare Email Sending (`createMailer`); see [deployment.md](deployment.md#email).
