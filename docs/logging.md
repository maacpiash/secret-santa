# Logging

Security and audit events go to **Workers Logs** as one JSON object per line (`observability` in `wrangler.jsonc`). Search them in the Cloudflare dashboard → Workers → `secret-santa` → Logs, by `event` (for example `event = "login.refused"`). Retention is Cloudflare's (7 days on Workers Paid).

## What a line may hold

**Ids only**: `userId` (the logged-in user, or `null`), `partyId`, `memberId`, `inviteId`, `organiserId`, counts and flags, and on refusals the caller's `ip` (`cf-connecting-ip`), to trace abuse.

**Never**: an email address, a name, a code, a token, a link, a cookie, or what a party message says. Where attempts on one address need following, log `addressHash`: SHA-256 of the normalised address, the same value `login_email_requests` stores. `audit-log.test.ts` checks this for a full sign-up, login and host flow.

Request logs (Cloudflare's own, one per request) are kept too, with **query strings redacted** (`redact_query_string`), because magic links carry their token in the query. Paths are kept, so share and invite links (`/p/…`, `/i/…`) do appear there; using one still needs a login, and a share-link join needs a host's approval.

## How to log

- In a route: `audit(c, event, fields)` (`presentation/audit.ts`) adds `userId`; `auditRefusal(...)` also adds `ip`. Log after the action succeeded.
- Elsewhere (Better Auth hooks): `logEvent(event, fields)` (`infrastructure/log.ts`).
- New event? Add it to the `AuditEvent` union and to the table below.
- Errors stay `console.error`, also without secrets (see [conventions.md](../.agents/docs/conventions.md#style)).

## Events

| Event | Fields | Logged by |
|---|---|---|
| `login.email_requested` | `method` (`magic-link`: has an account; `code`: new, sent only if allowed to sign up), `addressHash` | `POST /login` |
| `login.refused` | `reason` (`bot_check`, `daily_cap`, `not_invited_address`: opened an invite, typed another address), `addressHash`, `ip` | `POST /login` |
| `login.code_failed` | `reason` (`other_browser`, `wrong_code`), `addressHash`, `ip` | `POST /login/verify` |
| `login.link_failed` | `ip` | `POST /auth/continue` |
| `login.succeeded` | `userId`, `via` (Better Auth endpoint: `/sign-in/email-otp`, `/magic-link/verify`, `/callback/:id`) | Better Auth session hook |
| `logout` | `userId` | `POST /logout` |
| `signup.succeeded` | `userId`, `via` | Better Auth user hook |
| `signup.refused` | `reason` (`not_invited`; `not_invited_address`: this browser opened a live invite for another address, e.g. Google with a different account; `unverified_email`), `via`, `addressHash` | Better Auth user hook |
| `rate_limit.hit` | `limiter`, `path`, `ip` (never the key: for `LOGIN_EMAIL_LIMITER` it's an address) | every rate limiter |
| `account.google_added` | `userId`, `provider`, `via` (Google sign-up or linking) | Better Auth account hook |
| `account.google_unlinked` | `userId` | `POST /account/google/unlink` |
| `account.deleted` | `userId` | `POST /account/delete` |
| `party.created`, `party.updated` | `partyId` | party routes |
| `party.deleted` | `partyId` | `POST /parties/:id/delete` |
| `share_link.created`, `share_link.disabled` | `partyId` | share-link routes |
| `party_message.updated`, `party_message.reset` | `partyId`, `kind` (`invite_email`, `draw_email`, `reveal_page`) | `/parties/:id/messages/:slug` |
| `party_message.test_sent` | `partyId`, `kind` (never the address it went to) | `POST /parties/:id/messages/:slug` |
| `invites.sent` | `partyId`, `role`, `sent` (count) | `POST /parties/:id/invites` |
| `invite.resent`, `invite.revoked` | `partyId`, `inviteId` | invite routes |
| `invite.accepted` | `partyId` | `POST /i/:token` |
| `invite.refused` | `reason` (`wrong_email`, `expired`, `invalid_invite`, `party_not_open`), `ip` | `POST /i/:token` |
| `party.joined_by_link` | `partyId` | `POST /p/:token` |
| `member.approved`, `member.removed` | `partyId`, `memberId` | member routes |
| `member.co_host_changed` | `partyId`, `memberId`, `coHost` | member routes |
| `member.participation_changed` | `partyId`, `memberId`, `participates` | member routes |
| `member.left` | `partyId` | `POST /parties/:id/leave` |
| `party.locked`, `party.unlocked` | `partyId` (only when the status changed) | draw routes |
| `party.drawn` | `partyId`, `participants` (count; never who drew whom) | `POST /parties/:id/draw` |
| `draw.santa_took_over` | `partyId` (never who took over, or for whom) | leaving, removal, account deletion after the draw |
| `draw.loop_repaired` | `partyId` (never who moved) | leaving, removal, account deletion after the draw |
| `draw.cancelled` | `partyId`, `reason` (`too_few_left`, `no_repair`) | leaving, removal, account deletion after the draw |
| `exclusion.added`, `exclusion.removed` | `partyId` (only when something changed) | `/parties/:id/exclusions` |
| `organiser_invite.sent` | `inviteId` (only when an email went out) | `POST /platform/organisers/invite` |
| `organiser_invite.resent`, `organiser_invite.revoked` | `inviteId` | `/platform/organisers/invites/:inviteId/…` |
| `organiser_invite.accepted` | `userId` | `POST /o/:token` |
| `organiser_invite.refused` | `reason` (`wrong_email`, `expired`, `invalid_invite`), `ip` | `POST /o/:token` |
| `organiser.removed` | `organiserId` | `POST /platform/organisers/:userId/remove` |
