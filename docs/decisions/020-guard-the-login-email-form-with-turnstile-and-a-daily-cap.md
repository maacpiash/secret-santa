---
title: Guard the login email form with Turnstile and a daily cap
parent: Decisions
nav_order: 20
status: accepted
date: 2026-12-10
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Guard the login email form with Turnstile and a daily cap

## Context and Problem Statement

`POST /login` is the only form that emails someone who isn't logged in: sign-up codes, magic links and joining by link all start there. The per-minute rate limits count per IP and per address, so they don't stop someone spread across many IPs from flooding an inbox, or from using a leaked share link to send codes from our domain. And sign-up codes are 6 digits, so how many guesses an attacker gets decides how safe they are. How do we stop bots from using the form, and how do we bound code guessing?

## Decision Drivers

- Only the login page should loosen the strict CSP ([Allow scripts only by nonce on the pages that need them](019-allow-scripts-only-by-nonce-on-the-pages-that-need-them.md)).
- The check must fail closed.
- Failed bot checks mustn't use up someone's emails.
- Codes should stay easy to type on a phone, with autofill.
- No response may reveal who has an account.

## Considered Options

For bots:

- Rate limits alone
- Turnstile on every login form
- Turnstile on the login email form only, its script allowed by nonce and `'strict-dynamic'`
- Turnstile with `challenges.cloudflare.com` allowlisted in `script-src`

For codes:

- The per-minute limit alone
- Eight-digit codes
- Codes in Crockford's alphabet (Base32)
- 6-digit codes with a cap of 5 login emails a day per address, counted whether or not one is sent

## Decision Outcome

Chosen options: "Turnstile on the login email form only" and "6-digit codes with a daily cap of 5", because:

- the email form is the only one that emails a stranger, and the code form already allows 3 tries per code, each needing a new `POST /login`;
- the login page shows almost nothing an attacker controls, so loosening its CSP costs little, while pages with other people's names stay strict;
- the cap is what bounds guessing: 5 codes × 3 tries is 15 guesses a day against 10⁶ codes, about 0.5% a year for an attacker who never stops, and every attempt emails the victim;
- digits keep the number pad and phone autofill, and friends sign up once and stay logged in for 30 days.

The order on `POST /login`: the per-IP limit, then Turnstile (failing closed), then 3 emails a minute per address, then 5 a day per address (`claimLoginEmail`, in D1). Turnstile comes before the per-address limits, so failed checks can't use up someone's emails. The daily count includes refusals, so a refusal can't reveal who has an account.

### Consequences

- Good, because a bot can't send codes from our domain, however many IPs it has.
- Good, because guessing a code is bounded, and every attempt tells the victim.
- Good, because every page but login keeps `script-src 'none'`.
- Bad, because someone who asks for a sixth email in a day is refused until tomorrow.
- Bad, because Cloudflare's test keys can't be used in development (they have no `action`, and their hostname is `example.com`), so development uses real keys for `localhost`, and the end-to-end tests need a fake siteverify ([Test in real browsers with Playwright](028-test-in-real-browsers-with-playwright.md)).

### Confirmation

`features/auth/login-turnstile.test.ts`, `login-email-cap.test.ts`, `infrastructure/security/turnstile.test.ts` and `presentation/rate-limit.test.ts`; the end-to-end tests log in through the widget's stand-in.

## Pros and Cons of the Options

### Rate limits alone

- Bad, because they count per IP and per address, which many IPs get around.

### Turnstile on every login form

- Bad, because the code form is already bounded by the email form behind it.

### A host allowlist in `script-src`

- Bad, because it lets any script on that host run.

### The per-minute limit alone

- Bad, because 3 codes a minute allowed about 1.3% a day.

### Eight digits, or Crockford's alphabet

- Good, because there are more codes (32⁶ for Base32).
- Bad, because Base32 needs a text keyboard and autofills worse, and the cap already bounds guessing.

### Counting only emails actually sent

- Bad, because a refusal would then reveal who has an account.

## More Information

- 9 December 2026: decided to add Turnstile to the login page only and apply the strict CSP everywhere else.
- 10 December 2026: Turnstile on the login email form (`c09e6da`, former decision 40). Codes in Crockford Base32 were weighed, then kept numeric with a limit on attempts: the daily cap (`f64c27e`, former decision 41). The same day, the per-IP and per-address rate limits came with routing Better Auth's endpoints through our own (`b38ce17`).
- 12 December 2026: `TURNSTILE_SITEVERIFY_URL`, for the end-to-end tests only (`4562803`), in [Test in real browsers with Playwright](028-test-in-real-browsers-with-playwright.md).
- Details: [abuse-protection.md](../abuse-protection.md).
