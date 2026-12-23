# Roadmap

Build in this order; each step leaves something working and testable. Update this file as steps are completed.

## Done

### 1. Data model ✅

Tables, `CHECK`s, guarded-statement patterns and database triggers. See [data-model.md](data-model.md).

### 2. Auth foundation and login ✅

Per-request services middleware, cookies, layout; one email box; codes tied to the browser for new accounts; magic links (via the scanner-safe continue page) for existing ones; Google; logout; the sign-up gate in Better Auth's hook; platform owner rule. See [auth.md](auth.md).

### 3. Parties ✅

`features/parties/`: create (admins and organisers; creator becomes owner in one batch), my parties as the home page, party page with an owners' management view, edit details (all of them until drawn; the budget and swap date after the draw too), share link create/replace/turn off (raw token shown once, hash stored), delete the party (any host, any stage, typed `DELETE`; one guarded delete that cascades). Shared `requirePartyRole` in `src/application/`.

### 4. Membership ✅

`features/membership/`: share-link landing `GET /p/:token` (sets the join cookie; logged out → log in and come back), `POST /p/:token` (guarded insert as pending), and owner actions on the party page: approve, decline/remove, make host / make guest (any status; `last_owner` mapped), in/out of the draw; members leave (or withdraw a pending request) themselves while the party is open. Magic links now return to the page you logged in from (`next`).

### 5. Invites ✅

`features/invites/`: owners invite by email (one per line, up to 50; as guest or co-host) from `/parties/:id/invites`, and resend (new link, new 14-day expiry) or revoke. `GET /i/:token` sets the join cookie and checks the address; `POST /i/:token` accepts in one batch (guarded upsert + mark accepted). Accepting reactivates the row of someone who left or was removed, approves a pending member, and promotes (never demotes) existing members. Logout can return to an invite (`next`).

Also: **Your account** (`/account`) to link or unlink a Google account, including one with a different address, so both logins open the same account (refused when the Google address has its own account); and to **delete your account**. See [auth.md](auth.md#linking-google-with-a-different-address) and [product-rules.md](product-rules.md#deleting-an-account).

### 6. Lock, draw and reveal ✅

`features/draw/`: hosts lock (guarded: from open, nobody pending) and unlock (until the draw) from the party page; `run-draw` builds one gift loop with `shuffle.ts` (Fisher–Yates over `crypto.getRandomValues` with rejection sampling) and writes it with the status change in one `db.batch()`, for at least 3 participants, then emails each a link; `get-my-recipient` reads only the viewer's row, on its own `no-store` reveal page. Confirmed in a popover (or a page). Audit events `party.locked`, `party.unlocked`, `party.drawn`.

### 6b. The Santa takes over ✅

Leaving, removal by a host (confirmed on a page after the draw) and account deletion all go through `application/drop-out.ts`: whoever drew the leaver takes over their recipient, or, if only 2 would be left, the draw is cancelled and the party reopens. Migration 0004 changes two triggers so the database allows exactly that; stale plans fail and are retried. Emails `recipient-changed` and `draw-cancelled` (links only); audit events `draw.santa_took_over`, `draw.cancelled`.

### 6c. Who can't draw whom ✅

Hosts mark pairs who mustn't draw each other (both ways) on `/parties/:id/exclusions`, while open; guests never see them. The draw reshuffles around them, or refuses if impossible; a takeover that would break one is repaired by moving one more person, or the draw is cancelled. Migrations 0005 (table) and 0006 (triggers). See [product-rules.md](product-rules.md#who-cant-draw-whom), [Let hosts keep pairs from drawing each other](decisions/024-let-hosts-keep-pairs-from-drawing-each-other.md) and [Repair the loop when someone drops out after the draw](decisions/023-repair-the-loop-when-someone-drops-out-after-the-draw.md).

### 7. Platform ✅

`features/platform/`, for the platform owner only (anyone else gets a 404): `/platform` lists every party with its status, hosts (names and addresses) and member counts, **no pairings**; `/platform/organisers` invites organisers by email (resend, revoke) and removes the role (their parties carry on). `GET /o/:token` sets the join cookie so the invited address can sign up; `POST /o/:token` makes them an organiser in one guarded batch. Audit events `organiser_invite.*` and `organiser.removed`. See [product-rules.md](product-rules.md#organiser-invite-otoken), [Make organisers by invite and give the platform owner an overview](decisions/025-make-organisers-by-invite-and-give-the-platform-owner-an-overview.md).

### 7b. Custom party messages ✅

Hosts write the invite email, the draw email and a note on the reveal page in their own words, at `/parties/:id/messages`: a Trix editor (vendored, `bun run vendor:trix`), placeholders as chips (Insert field menu, or type `{{`), cleaned on the server (`infrastructure/content/`), saved with a guarded upsert while the message can still go out. Preview, "Email me a test" (10 an hour) and "Go back to the default". Migration 0007. See [product-rules.md](product-rules.md#custom-party-messages), [Let hosts write party messages in a rich-text editor](decisions/026-let-hosts-write-party-messages-in-a-rich-text-editor.md).

## Next

### 8. Hardening (before the first real party)

- **Real mailer** ✅ Cloudflare Email Sending on `santa.ahadchowdhury.com` (Workers Paid active), per-party sender addresses, HTML parts. See [deployment.md](deployment.md#email).
- **Turnstile** ✅ on the login email form, with a nonce-based CSP on that page only. See [auth.md](auth.md#rate-limiting-and-bots).
- **Workers Rate Limiting binding** ✅ on every login form (per IP), on login emails (per address) and on invite sending (per host). See [auth.md](auth.md#rate-limiting-and-bots).
- **Layer rules** ✅ enforced by `bun run lint` (`import/no-restricted-paths` in `bunfig.toml`) rather than `dependency-cruiser`. See [ARCHITECTURE.md](../ARCHITECTURE.md#dependency-rules). Running the checks in CI is still to do.
- **Vitest suite**: port the cases in [testing.md](testing.md).
- **Content-Security-Policy** ✅ no scripts, styles only from `public/styles.css`, images (the favicon) only from this site; the login page allows Turnstile's script by nonce.
- Friendly error pages; map trigger error codes in `presentation/`.

### 9. Deploy

Custom Domain, secrets, remote migrations, Google redirect URI, `pia.sh/santa`. See [deployment.md](deployment.md).

## Later

- **Multi-tenancy polish:** more organisers, per-party admin views. The data model already supports it.
- **Durable Object per party:** only if live dashboards or heavier concurrency appear. See
  [ARCHITECTURE.md](../ARCHITECTURE.md#where-durable-objects-might-fit-later).
- **Wishlists / anonymous questions to your recipient.**

## Open questions

Decide these before building the step that needs them, then record the answer in [decisions/](decisions/index.md):

- None open.
