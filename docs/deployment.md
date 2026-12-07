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

5. **Google OAuth client:** redirect URI `https://santa.ahadchowdhury.com/api/auth/callback/google` (plus the localhost one for dev). Authorised JavaScript origins aren't needed (server-side redirect flow).
6. **Email provider:** see below. `consoleMailer` must not be used in production.
7. **Short link:** add `pia.sh/santa` → `https://santa.ahadchowdhury.com` in the pia.sh shortener's KV.

## Each deploy

```sh
bun run typecheck && bun run test
bun run db:migrate:remote        # only if there are new migrations
bun run deploy
```

Apply migrations **before** deploying code that depends on them. Migrations should be backwards compatible with the currently deployed code (add before you use; remove after you've stopped using).

## Email

Not chosen yet. Options:

| Option | Notes |
|---|---|
| Cloudflare Email Service | Native Workers binding (`env.EMAIL.send`). Sending to arbitrary recipients requires the **Workers Paid** plan; was in public beta at the time of writing. |
| Resend | HTTP API; free tier is plenty for a friends' party. |

Either way:

- Implement the `Mailer` interface in `src/infrastructure/email/` and select it in `src/index.tsx` (`services({ mailer: … })`), e.g. by an env var, keeping `consoleMailer` for local dev.
- Send from e.g. `santa@ahadchowdhury.com`, with **SPF, DKIM and DMARC** set up for that domain in Cloudflare DNS.
- Send each email individually; never put several guests in To/CC.

## Before the first real party

Work through the "Hardening" section of [roadmap.md](roadmap.md): Turnstile and rate limiting on `/login`, a real mailer, layer rules in CI.
