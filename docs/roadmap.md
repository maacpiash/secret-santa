# Roadmap

Build in this order; each step leaves something working and testable. Update this file as steps are completed.

## Done

### 1. Data model ✅

Tables, `CHECK`s, guarded-statement patterns and database triggers. See [data-model.md](data-model.md).

### 2. Auth foundation and login ✅

Per-request services middleware, cookies, layout; one email box; codes tied to the browser for new accounts; magic links (via the scanner-safe continue page) for existing ones; Google; logout; the sign-up gate in Better Auth's hook; platform owner rule. See [auth.md](auth.md).

### 3. Parties ✅

`features/parties/`: create (admins and organisers; creator becomes owner in one batch), my parties as the home page, party page with an owners' management view, edit details (until drawn), share link create/replace/turn off (raw token shown once, hash stored). Shared `requirePartyRole` in `src/application/`.

### 4. Membership ✅

`features/membership/`: share-link landing `GET /p/:token` (sets the join cookie; logged out → log in and come back), `POST /p/:token` (guarded insert as pending), and owner actions on the party page: approve, decline/remove, make host / make guest (any status; `last_owner` mapped), in/out of the draw; members leave (or withdraw a pending request) themselves while the party is open. Magic links now return to the page you logged in from (`next`).

### 5. Invites ✅

`features/invites/`: owners invite by email (one per line, up to 50; as guest or co-host) from `/parties/:id/invites`, and resend (new link, new 14-day expiry) or cancel. `GET /i/:token` sets the join cookie and checks the address; `POST /i/:token` accepts in one batch (guarded upsert + mark accepted). Accepting reactivates the row of someone who left or was removed, approves a pending member, and promotes (never demotes) existing members. Logout can return to an invite (`next`).

Also: **Your account** (`/account`) to link or unlink a Google account, including one with a different address, so both logins open the same account (refused when the Google address has its own account); and to **delete your account**. See [auth.md](auth.md#linking-google-with-a-different-address) and [product-rules.md](product-rules.md#deleting-an-account).

## Next

### 6. Lock, draw and reveal (`features/draw/`)

- `lock-party` / `unlock-party`: guarded statements (see [data-model.md](data-model.md#guarded-statements-race-safe-state-changes)).
- `shuffle.ts`: pure Fisher–Yates with an injected random source; single loop.
- `run-draw`: owners; party locked; at least the minimum number of participants; one `db.batch()`; then email each participant.
- `get-my-recipient`: only the row where `giver_id = actor.id`.

**Done when:** an owner can lock and draw, every participant sees only their own recipient, and the [privacy rules](product-rules.md#privacy-rules) hold.

### 7. Platform (`features/platform/`)

- `invite-organiser` / accept: platform owner only; accepting sets `user.role = 'organiser'`.
- `platform-overview`: parties, owners, member counts; **no pairings**.

### 8. Hardening (before the first real party)

- **Real mailer** ✅ Cloudflare Email Sending on `santa.ahadchowdhury.com` (Workers Paid active), per-party sender addresses, HTML parts. See [deployment.md](deployment.md#email).
- **Turnstile** ✅ on the login email form, with a nonce-based CSP on that page only. See [auth.md](auth.md#rate-limiting-and-bots).
- **Workers Rate Limiting binding** ✅ on every login form (per IP), on login emails (per address) and on invite sending (per host). See [auth.md](auth.md#rate-limiting-and-bots).
- **`dependency-cruiser`** rules for the layers in [ARCHITECTURE.md](../ARCHITECTURE.md), run in CI.
- **Vitest suite**: port the cases in [testing.md](testing.md).
- **Content-Security-Policy** ✅ no scripts, styles only from `public/styles.css`; the login page allows Turnstile's script by nonce.
- Friendly error pages; map trigger error codes in `presentation/`.

### 9. Deploy

Custom Domain, secrets, remote migrations, Google redirect URI, `pia.sh/santa`. See [deployment.md](deployment.md).

## Later

- **Multi-tenancy polish:** more organisers, per-party admin views. The data model already supports it.
- **Durable Object per party:** only if live dashboards or heavier concurrency appear. See
  [ARCHITECTURE.md](../ARCHITECTURE.md#where-durable-objects-might-fit-later).
- **Exclusions** (e.g. couples don't draw each other): reshuffle until no rule is broken.
- **Wishlists / anonymous questions to your recipient.**

## Open questions

Decide these before building the step that needs them, then record the answer in [decisions.md](decisions.md):

- **Minimum participants for a draw:** proposed 3.
- **Draw email content:** proposed a link only, recipient name not in the email.
- **What happens if a participant must drop out after the draw** (including deleting their account)? Currently: manual fix by the platform owner. Their Santa could take over their recipient, but `assignments_only_valid_pairs` only allows inserts while the party is locked.
