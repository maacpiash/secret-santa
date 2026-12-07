# Roadmap

Build in this order; each step leaves something working and testable. Update this file as steps are completed.

## Done

### 1. Data model ✅

Tables, `CHECK`s, guarded-statement patterns and database triggers. See [data-model.md](data-model.md).

### 2. Auth foundation and login ✅

Per-request services middleware, cookies, layout; one email box; codes tied to the browser for new accounts; magic links (via the scanner-safe continue page) for existing ones; Google; logout; the sign-up gate in Better Auth's hook; platform owner rule. See [auth.md](auth.md). The home page (`GET /`) is a placeholder.

## Next

### 3. Parties (`features/parties/`)

- `create-party`: platform role `admin` or `organiser`; inserts the party and the creator as `owner` (`approved`, `source: 'creator'`) in one batch.
- `list-my-parties`: becomes the home page (`/`); parties the user is a non-removed member of, with their role and the party status.
- `get-party`: party page for members; owners see the management view.
- `update-party`: name, budget, swap date (owners; party not drawn).
- `rotate-share-link` / `disable-share-link`: owners; returns the raw token **once** to display; stores the hash.
- `requirePartyRole(db, partyId, userId, 'owner')` as a shared application-level check (top-level, since several features need it).

**Done when:** an organiser can create a party, see it on the home page, edit it, and generate a share link.

### 4. Membership (`features/membership/`)

- `GET /p/:token`: share-link landing. Shows the party name if the link is valid and the party is open. Sets the join cookie (`setJoinContext`). Logged out → "Log in or sign up to join", which goes to `/login?next=/p/:token`.
- `POST /p/:token`: logged in → guarded insert as `pending` (`source: 'link'`). Already a member → just redirect.
- `approve-member`, `remove-member`: owners; party open.
- `set-co-host` (promote/demote): owners; the `last_owner` trigger is the backstop.
- `set-participates`: owners; party open.

**Done when:** a friend can open the share link, sign up, request to join, and an owner can approve them.

### 5. Invites (`features/invites/`)

- `send-invites`: owners enter emails (one per line); creates invites (expiry e.g. 14 days) and emails each a `/i/:token` link.
- `GET /i/:token`: sets the join cookie (`kind: 'invite'`); logged out → `/login?next=/i/:token`.
- `POST /i/:token` (`accept-invite`): logged-in user's email must equal the invite's; inserts an approved member with the invite's role (guarded on open); marks the invite accepted, in one batch.
- `revoke-invite`, `resend-invite`.

**Done when:** an owner can invite an email address and that person can join without needing approval.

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

- **Real mailer** (see [deployment.md](deployment.md#email)).
- **Turnstile** on the login form.
- **Workers Rate Limiting binding** on `POST /login` (per email and per IP) and on invite sending.
- **`dependency-cruiser`** rules for the layers in [ARCHITECTURE.md](../ARCHITECTURE.md), run in CI.
- **Vitest suite**: port the cases in [testing.md](testing.md).
- **Content-Security-Policy** via `secureHeaders` (no inline scripts, or nonces).
- Friendly error pages; map trigger error codes in `presentation/`.

### 9. Deploy

Custom Domain, secrets, remote migrations, Google redirect URI, `pia.sh/santa`. See [deployment.md](deployment.md).

## Later

- **Multi-tenancy polish:** more organisers, per-party admin views. The data model already supports it.
- **Durable Object per party:** only if live dashboards or heavier concurrency appear. See [ARCHITECTURE.md](../ARCHITECTURE.md#where-durable-objects-might-fit-later).
- **Exclusions** (e.g. couples don't draw each other): reshuffle until no rule is broken.
- **Wishlists / anonymous questions to your recipient.**

## Open questions

Decide these before building the step that needs them, then record the answer in [decisions.md](decisions.md):

- **Minimum participants for a draw:** proposed 3.
- **Draw email content:** proposed a link only, recipient name not in the email.
- **Invite expiry:** proposed 14 days.
- **Can a member leave a party themselves** (before lock), or only be removed by an owner?
- **What happens if a participant must drop out after the draw?** Currently: manual fix by the platform owner.
