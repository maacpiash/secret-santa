---
title: Send email through Cloudflare from each party's address
parent: Decisions
nav_order: 16
status: accepted
date: 2026-12-08
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Send email through Cloudflare from each party's address

## Context and Problem Statement

The app sends login codes, magic links, invites and draw emails. The domain it's deployed under may already run its own mail, often with strict SPF and DMARC `p=reject`, and its DNS is on Cloudflare. Guests get emails from several parties a year and should recognise which is which. Which service sends the mail, from what address, and how does local development avoid sending real email?

## Decision Drivers

- No API keys to manage, if possible.
- The root domain's own mail and reputation must stay untouched.
- Guests should recognise a party's emails in their inbox.
- Guests should never see a host's email address.
- A misconfigured environment must not silently stop sending in production.

## Considered Options

For the service:

- Resend
- Cloudflare Email Sending on the root domain
- Cloudflare Email Sending on a subdomain used only by the app (the domain of `EMAIL_FROM`, such as `santa.example.com`)

For the sender:

- One sender for everything
- Each party's own address, with `Reply-To` set to the inviter
- Each party's own address (`parties.email_name`, chosen by the hosts, defaulted from the party name), with no `Reply-To`

For choosing the mailer locally:

- By URL scheme
- Wrangler's simulated binding
- `EMAIL_TRANSPORT`: anything but `console` sends for real

## Decision Outcome

Chosen options: "Cloudflare Email Sending on the subdomain", "each party's own address, no `Reply-To`" and "`EMAIL_TRANSPORT`", because:

- the native binding needs no API key, and a subdomain keeps Cloudflare's records and the app's sending reputation away from the root domain's mail;
- guests recognise the party in their inbox, and any local part on the domain can send with no setup;
- local development needs codes in the terminal, and a missing or mistyped value should fail towards sending, not towards silently printing in production.

The party's email name is validated in the app, not by a `CHECK`, and isn't unique. Account emails (codes, magic links) come from `EMAIL_FROM`, whose local part parties can't take.

### Consequences

- Good, because there's no third-party account or key.
- Good, because the root domain's SPF and DMARC are unaffected.
- Good, because each party's emails come from a name guests know.
- Bad, because Email Sending needs the Workers Paid plan.
- Bad, because a deployment on `workers.dev` still needs a domain on Cloudflare to send from.
- Bad, because a wrong `EMAIL_TRANSPORT` value sends real email from a development machine, which is the safer of the two failures.

### Confirmation

`infrastructure/email/mailer.test.ts` and `cloudflare.test.ts`; tests and the end-to-end server set `EMAIL_TRANSPORT=console`.

## Pros and Cons of the Options

### Resend

- Good, because it's a well-known transactional email service.
- Bad, because it's another account and an API key, where Cloudflare has a native binding.

### Cloudflare on the root domain

- Bad, because onboarding it would touch the root domain's own mail setup.

### `Reply-To` set to the inviter

- Good, because replies would reach a host.
- Bad, because it puts a host's email address in front of every guest.

### A `CHECK` constraint on the email name, or unique email names

- Bad, because a table-level `CHECK` makes drizzle-kit rebuild `parties`, and dropping it cascades to members and invites; uniqueness buys nothing, since the display names differ.

### Wrangler's simulated binding locally

- Bad, because it writes email bodies to temporary files instead of showing codes in the terminal.

## More Information

- Decided on 8 December 2026 (`61bd4fb`, former decisions 33, 34 and 35). The same day, Email Sending was provisioned on the subdomain (it needed an upgrade to Workers Paid), and a test email from a party address reached several providers. The question that led to per-party addresses: sending from any address the hosts choose on the subdomain needs no provisioning. Migration `0002` added `parties.email_name`.
- Details: [auth.md](../auth.md#email), [product-rules.md](../product-rules.md#party-emails).
