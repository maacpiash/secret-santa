---
title: Log in with email codes, magic links or Google
parent: Decisions
nav_order: 1
status: accepted
date: 2026-12-08
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Log in with email codes, magic links or Google

## Context and Problem Statement

Guests are friends and family who join a party or two a year, mostly from a phone and an invite. They need to sign up and log in without a password, and the app needs a way to reach them (invites, the draw). How should people sign up and log in?

## Decision Drivers

- Nobody should have to install anything, change settings in another app, or remember a password.
- A mistyped email address must not let a stranger in.
- Returning users should get in with as few steps as possible.
- Email scanners and link previews open links; they must not use up a single-use one.

## Considered Options

- Facebook Login with a Messenger bot
- A magic link for sign-up and every login
- A six-digit code for every login
- A code tied to the browser for sign-up, a magic link behind a "Continue" button for later logins, and Google alongside

For where people land after logging in:

- Always on the home page (`/`)
- Back where they started, carried as `next` through the magic link

## Decision Outcome

Chosen options: "a code tied to the browser for sign-up, a magic link for later logins, and Google alongside", because it's the only option where a mistyped address can't let a stranger in, and returning users still get in with one click; and "back where they started", because people often log in on the way to a share link.

- **Sign-up:** a 6-digit code, which works only in the browser that asked for it (a signed `code_for` cookie).
- **Later logins:** a magic link. It opens a page with a "Continue" button, and only that button's POST uses the token.
- **Coming back:** magic links carry `next` (login form → Better Auth's `callbackURL` → our email link → `safeNext` on arrival), so someone who opens a share link while logged out comes back to it after logging in.
- **Google** is offered on the same page.

### Consequences

- Good, because a code that reaches the wrong person is useless outside the browser that asked for it.
- Good, because a scanner or preview that opens a magic link only sees a button, so the link still works for its owner.
- Good, because returning users click a link instead of typing a code.
- Bad, because there are two email flows (code and link) to build, test and explain.
- Bad, because codes can be guessed. How that's bounded: [Guard the login email form with Turnstile and a daily cap](020-guard-the-login-email-form-with-turnstile-and-a-daily-cap.md).

### Confirmation

Route tests in `features/auth/` and the cases listed under "Auth" in [testing.md](../testing.md): a code entered in a different browser is refused; `GET /auth/continue` doesn't log in, its `POST` does, and the link works once; Better Auth's own `GET /api/auth/magic-link/verify` answers 404.

## Pros and Cons of the Options

### Always landing on the home page

- Good, because there's no `next` to carry or check.
- Bad, because someone who opened a share link while logged out loses it after logging in.

### Facebook Login with a Messenger bot

- Good, because most guests already have Facebook.
- Bad, because Meta's Messenger API can't message people who haven't messaged a Page first, and Login IDs can't be used for messaging.
- Bad, because letting testers in needs every friend to accept an invite in their Facebook settings.

### A magic link for sign-up and every login

- Good, because it's one click every time.
- Bad, because whoever receives a mistyped email gets in with one click.

### A six-digit code for every login

- Good, because one flow covers everyone.
- Neutral, because it's still a valid alternative if magic links cause trouble.
- Bad, because returning users type a code every time.

## More Information

- Decided on 8 December 2026 when the project was set up (`dd67e2c`, former decisions 1, 3 and 4). Magic links carrying `next` (former decision 26) came the same day with share links (`1fe898c`).
- Related: [Build authentication on Better Auth behind our own routes](003-build-authentication-on-better-auth-behind-our-own-routes.md), [Let people link a Google account with another address](017-let-people-link-a-google-account-with-another-address.md).
- Details: [auth.md](../auth.md#flows).
