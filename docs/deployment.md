# Deployment

Production runs at **https://santa.ahadchowdhury.com** as a Cloudflare Worker with a Custom Domain. DNS for `ahadchowdhury.com` is on Cloudflare.

## One-time setup

1. **D1 database:** `bunx wrangler d1 create santa` (done; binding `DB`, `migrations_dir: "migrations"`).
2. **Custom Domain** in `wrangler.jsonc`:

   ```jsonc
   "routes": [{ "pattern": "santa.ahadchowdhury.com", "custom_domain": true }]
   ```

3. **Vars** in `wrangler.jsonc`:

   ```jsonc
   "vars": {
     "BETTER_AUTH_URL": "https://santa.ahadchowdhury.com",
     "PLATFORM_OWNER_EMAIL": "…"
   }
   ```

   If the repo is public, consider making `PLATFORM_OWNER_EMAIL` a secret instead, to keep the address off GitHub.

4. **Secrets** (use different values from local):

   ```sh
   bunx wrangler secret put BETTER_AUTH_SECRET
   bunx wrangler secret put COOKIE_SECRET
   bunx wrangler secret put GOOGLE_CLIENT_ID
   bunx wrangler secret put GOOGLE_CLIENT_SECRET
   ```

5. **Google OAuth client:** the production client has one redirect URI, `https://santa.ahadchowdhury.com/api/auth/callback/google`, and nothing else; localhost uses a separate dev client (see [auth.md](auth.md)). Authorised JavaScript origins aren't needed (server-side redirect flow).
6. **Email:** Workers Paid plan active (see below), and `EMAIL_TRANSPORT` left as `cloudflare` (never `console`) in production.
7. **Short link:** add `pia.sh/santa` → `https://santa.ahadchowdhury.com` in the pia.sh shortener's KV.
8. **Rate limits:** the `ratelimits` in `wrangler.jsonc` use `namespace_id`s 5201–5203. A namespace is shared by every Worker on the account that names it, so no other Worker (pia.sh included) should use those numbers.
9. **Turnstile:** one widget (Managed mode) with domains `santa.ahadchowdhury.com`, `localhost` and `127.0.0.1`. Its site key is `TURNSTILE_SITE_KEY` in `wrangler.jsonc`; its secret is `bunx wrangler secret put TURNSTILE_SECRET` (and `TURNSTILE_SECRET` in `.env` for dev). Each deployment accepts only tokens solved on its own hostname.

## Each deploy

```sh
bun run typecheck && bun run lint && bun run test
bun run db:migrate:remote        # only if there are new migrations
bun run deploy
```

Apply migrations **before** deploying code that depends on them (for example, `0002_party-email-name` must be applied remotely before the code that reads `parties.email_name`). Migrations should be backwards compatible with the currently deployed code (add before you use; remove after you've stopped using).

## Email

**Cloudflare Email Sending**, through the `send_email` binding `EMAIL` (no API key). `createMailer` in `src/infrastructure/email/` picks it unless `EMAIL_TRANSPORT=console` (local dev, tests).

- **Sending domain:** `santa.ahadchowdhury.com`, onboarded with `wrangler email sending enable santa.ahadchowdhury.com`. Cloudflare's records all live under the subdomain: MX and SPF on `cf-bounce.santa…`, DKIM on `cf-bounce._domainkey.santa…`, DMARC (`p=reject`) on `_dmarc.santa…`. The root domain's own mail (MX, `v=spf1 mx -all`, DMARC) is untouched. Check with `wrangler email sending dns get santa.ahadchowdhury.com`.
- **Sender:** account emails (codes, magic links) come from `EMAIL_FROM` / `EMAIL_FROM_NAME` (`noreply@santa.ahadchowdhury.com`, "Secret Santa"). Party emails come from `"<party name>" <email_name@santa.ahadchowdhury.com>`, where `email_name` is set per party (the domain is taken from `EMAIL_FROM`). Any address on the sending domain can send, so nothing needs provisioning per party. Parties without an `email_name` fall back to `EMAIL_FROM`.
- **No inbox:** nothing receives mail at these addresses, so replies bounce. Emails say what to do instead (open the link).
- **Plan:** sending to arbitrary recipients needs **Workers Paid**. On Workers Free, sends to unverified addresses fail with `E_RECIPIENT_PLAN_RESTRICTED` (seen 2026-12-08).
- Send each email individually; never put several guests in To/CC. Every email has a text part and an HTML part (built by `toHtml`, inline styles, everything escaped).
- Failures are logged (with the Email Sending error code) by the mailer's `waitUntil` wrapper; the request itself never fails because of email.

## Before the first real party

Work through the "Hardening" section of [roadmap.md](roadmap.md): layer rules in CI.
