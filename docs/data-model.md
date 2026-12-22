# Data model

D1 (SQLite) through Drizzle ORM. Schema source files:

- `src/infrastructure/data/auth-schema.ts`: **generated** by Better Auth's CLI. Never edit by hand.
- `src/infrastructure/data/schema.ts`: our tables.
- `migrations/0001_*invariants*.sql`: hand-written rules (triggers, an index on Better Auth's `user` table).

## Conventions

| Thing | Convention |
|---|---|
| IDs | `TEXT`, `crypto.randomUUID()`, typed as branded `PartyId`, `InviteId`, `UserId` via `.$type<>()` |
| Timestamps | `INTEGER` unix **milliseconds** (`mode: 'timestamp_ms'` → `Date` in TypeScript) |
| Calendar dates | `TEXT` `YYYY-MM-DD` (`IsoDate`), validated with `swap_date is date(swap_date)` |
| Money | `INTEGER` cents + `currency` (default `AUD`) |
| Emails | Stored trimmed + lowercased; `invites` has a `CHECK` enforcing it |
| Link tokens | Only `sha256Hex(token)` is stored; the raw token lives only in the URL |
| Enums | `TEXT` + a `CHECK (col in (...))` built from the same `as const` tuple as the TypeScript union (`oneOf()` in `schema.ts`) |
| Deletes | No hard deletes, except deleting a whole party (cascades). Members are `removed`, invites `revoked`. A party message goes back to the default by deleting its row. |
| Foreign keys | Enforced (D1's default). Our tables reference `user` **without** cascade, so a user who's in a party can't be deleted by accident. Exceptions, where losing the link loses nothing: `party_messages.updated_by` (`SET NULL`) and `message_test_sends.user_id` (`CASCADE`). |

## Tables

### Better Auth (generated)

| Table | Holds |
|---|---|
| `user` | Account: `email` (unique), `name`, `email_verified`, `image`, **`role`** (`admin`/`organiser`/`user`, our additional field) |
| `session` | Sessions; deleted with the user |
| `account` | One row per login method linked to a user (e.g. Google); deleted with the user |
| `verification` | Email codes and magic-link tokens, **hashed** |

### Ours

**`parties`**: `id`, `name`, `status` (`open`/`locked`/`drawn`), `budget_cents`, `currency`, `swap_date`, `email_name` (local part of the party's sender address; validated in the app, not by a `CHECK`, see [Send email through Cloudflare from each party's address](decisions/016-send-email-through-cloudflare-from-each-partys-address.md); `NULL` for parties made before it existed), `join_token_hash` (share link; `NULL` = off; unique), `created_by` (audit only; ownership is in `party_members`), `created_at`, `locked_at`, `drawn_at`, `drawn_by`.

**`invites`**: one table for both kinds.

| Column | Party invite | Organiser invite |
|---|---|---|
| `kind` | `party` | `organiser` |
| `party_id` | set | `NULL` |
| `role` | `guest` or `owner` (co-host) | `NULL` |

Plus `email`, `token_hash` (unique), `invited_by`, `created_at`, `expires_at`, `accepted_at`, `accepted_by`, `revoked_at`. Partial unique indexes allow **one open invite** (not accepted or revoked) per (party, email) and per organiser email.

**`party_members`**: primary key `(party_id, user_id)`. `role` (`owner`/`guest`), `status` (`pending`/`approved`/`removed`), `participates`, `source` (`creator`/`invite`/`link`), `invite_id`, `joined_at`, `approved_at`, `approved_by`, `removed_at`. Indexed on `user_id` for "my parties". `CHECK`: owners are always approved.

**`login_email_requests`**: `address_hash` (SHA-256 of the normalised address, never the address), `requested_at`. One row per login-email request that passed the bot check, for the daily cap per address (`features/auth/login-email-cap.ts`). Rows older than a day are deleted as new ones come in; the only table that forgets on its own.

**`exclusions`**: primary key `(party_id, user_a, user_b)`, `CHECK user_a < user_b` (one row per pair, both ways), `created_at`. Both ids are composite foreign keys to `party_members`, cascading (account deletion removes the pairs). Hosts-only; see [product-rules.md](product-rules.md#who-cant-draw-whom).

**`party_messages`**: a party's own wording for a message; no row means the default ([product-rules.md](product-rules.md#custom-party-messages)). Primary key `(party_id, kind)`, `kind` one of `invite_email`/`draw_email`/`reveal_page` (`PARTY_MESSAGE_KINDS`). `subject` and `button_label` (plain text with `{{placeholders}}`) are set for the two emails and `NULL` for `reveal_page` (`CHECK`). `body_html` is only ever stored **cleaned** (`infrastructure/content/sanitise.ts`): `p`, `h2`, `br`, `strong`, `em`, `ul`, `ol`, `li` and `a href` (https only), placeholders written `{{name}}`, and cleaned again whenever it's read. `updated_at`, `updated_by` (`SET NULL` when they delete their account). Cascades with the party.

**`message_test_sends`**: `user_id` (cascades), `sent_at`. One row per test email a host sends themselves from the message editor, for the hourly cap (`features/parties/send-test-message.ts`). Rows older than an hour are deleted as new ones come in, like `login_email_requests`.

**`assignments`**: primary key `(party_id, giver_id)`; unique `(party_id, recipient_id)`; `CHECK giver_id <> recipient_id`; both ids are composite foreign keys to `party_members`. **Never listed in any UI.**

## Database-enforced rules (triggers)

In the custom invariants migration. Services check these first to give friendly errors; the triggers are the backstop. The `RAISE` messages double as error codes.

| Rule | Mechanism | Error |
|---|---|---|
| Exactly one platform owner | Partial unique index on `user(role) WHERE role = 'admin'` | `UNIQUE constraint failed` |
| Nobody joins a party that isn't open | `BEFORE INSERT ON party_members` | `party_not_open` |
| A party keeps at least one approved owner | `BEFORE UPDATE OF role, status ON party_members` | `last_owner` |
| Who's in the draw is frozen once locked; after the draw, someone can be removed only once their assignments are gone | `BEFORE UPDATE OF status, participates` when party ≠ open (0004) | `party_not_open` |
| Assignments only between approved participants who aren't an excluded pair: during the draw, or after it to fill a gap (giver has none, recipient has no giver, 3+ still in the draw) | `BEFORE INSERT ON assignments` (0004, 0006) | `invalid_assignment` |
| Exclusions added only while the party is open (removing is guarded in the app: a `DELETE` trigger would block the cascades) | `BEFORE INSERT ON exclusions` (0006) | `party_not_open` |
| Assignments can't be edited | `BEFORE UPDATE ON assignments` | `assignments_immutable` |

There's intentionally **no `DELETE` trigger** for the last owner: triggers also fire on cascading deletes, so it would block deleting a party. The app never deletes member rows (it sets `status = 'removed'`).

## Guarded statements (race-safe state changes)

Never check-then-write in two statements for these:

```sql
-- Join (share link): only succeeds while open
INSERT INTO party_members (...) SELECT ... WHERE EXISTS (SELECT 1 FROM parties WHERE id = ? AND status = 'open');

-- Lock: only from open, only with nobody pending
UPDATE parties SET status = 'locked', locked_at = ?
 WHERE id = ? AND status = 'open'
   AND NOT EXISTS (SELECT 1 FROM party_members WHERE party_id = ? AND status = 'pending');

-- Unlock: only from locked, so it can't reopen a drawn party
UPDATE parties SET status = 'open', locked_at = NULL WHERE id = ? AND status = 'locked';

-- Draw: insert all assignments, then mark drawn, in ONE db.batch()
UPDATE parties SET status = 'drawn', drawn_at = ?, drawn_by = ? WHERE id = ? AND status = 'locked';

-- Save a party message: only while its party's status allows it (invite: open; draw: open or locked)
INSERT INTO party_messages (...) SELECT ... FROM parties WHERE id = ? AND status IN (...)
  ON CONFLICT (party_id, kind) DO UPDATE SET subject = excluded.subject, ...;
-- Back to the default: the same guard
DELETE FROM party_messages WHERE party_id = ? AND kind = ? AND party_id IN (SELECT id FROM parties WHERE id = ? AND status IN (...));

-- A capped count (login emails a day, test emails an hour): insert only while under the cap
INSERT INTO message_test_sends SELECT ?, ? WHERE (SELECT count(*) FROM message_test_sends WHERE user_id = ? AND sent_at > ?) < 10;
```

Dropping out after the draw (`application/drop-out.ts`), in one batch:

```sql
-- The Santa takes over
DELETE FROM assignments WHERE party_id = ? AND (giver_id = :leaver OR recipient_id = :leaver);
UPDATE party_members SET status = 'removed', ... WHERE party_id = ? AND user_id = :leaver;  -- or DELETE (account deletion)
INSERT INTO assignments (party_id, giver_id, recipient_id, created_at) VALUES (?, :santa, :their_recipient, ?);

-- Or, if that pair is excluded: repair, moving :moved into the gap (exact pairs, so a stale plan fails)
DELETE FROM assignments WHERE party_id = ? AND (giver_id = :leaver OR recipient_id = :leaver);
DELETE FROM assignments WHERE party_id = ? AND giver_id = :moved_santa AND recipient_id = :moved;
DELETE FROM assignments WHERE party_id = ? AND giver_id = :moved AND recipient_id = :moved_recipient;
UPDATE party_members SET status = 'removed', ... WHERE party_id = ? AND user_id = :leaver;
INSERT INTO assignments ... VALUES (?, :santa, :moved, ?), (?, :moved, :their_recipient, ?), (?, :moved_santa, :moved_recipient, ?);

-- Or, with only 2 left (or no repair): cancel
DELETE FROM assignments WHERE party_id = ?;
UPDATE parties SET status = 'open', locked_at = NULL, drawn_at = NULL, drawn_by = NULL WHERE id = ? AND status = 'drawn';
UPDATE party_members SET status = 'removed', ... WHERE party_id = ? AND user_id = :leaver;
```

The plan (who's the Santa, how many are left) is read first; if someone else dropped out in between, a trigger refuses part of the batch, nothing is written, and the app plans again.

The draw's inserts come first because `assignments_only_valid_pairs` only accepts them while the party is locked. A second draw fails on the primary key, so nothing of it is written. D1 allows 100 bound parameters per statement, so `run-draw.ts` inserts 25 assignment rows (4 columns) per statement, all in the same batch.

Check the affected row count: `0` means someone else got there first, or the precondition failed.

## Migrations workflow

Migrations live in `migrations/` at the project root (`out` in `drizzle.config.ts`, `migrations_dir` in `wrangler.jsonc`). Wrangler applies them in number order.

| Change | Steps |
|---|---|
| Our tables | Edit `schema.ts` → `bunx drizzle-kit generate --name=<kebab-case>` → review SQL → `bun run db:migrate:local` |
| Better Auth options (new plugin/field) | Edit `options.ts` → `bun run auth:generate` → `bunx drizzle-kit generate --name=<name>` → apply |
| Triggers / hand-written SQL | `bunx drizzle-kit generate --custom --name=<name>` → write SQL in the empty file (separate statements with `--> statement-breakpoint`) → apply |

Rules:

- **Never edit a migration that's been applied anywhere.** Add a new one.
- Always use `--custom` for hand-written SQL, so Drizzle records it in `migrations/meta/_journal.json` and the numbering stays consistent.
- Apply to production with `bun run db:migrate:remote` only when deploying code that needs it.
- After changing `auth-schema.ts` or `schema.ts`, `bunx drizzle-kit generate` should be the only thing that produces SQL; if it reports changes you didn't intend, a path or import is wrong.

## SQLite gotcha: CHECK and NULL

A `CHECK` whose expression evaluates to `NULL` **passes**. Examples caught while building this schema:

- `swap_date = date(swap_date)` let `2026-13-01` through, because `date('2026-13-01')` is `NULL`. Fixed with `swap_date is date(swap_date)`.
- `role in ('owner','guest')` let a `NULL` role through inside an `AND`. Fixed with an explicit `role is not null`.

When writing a `CHECK`, ask "what if this column is NULL?"
