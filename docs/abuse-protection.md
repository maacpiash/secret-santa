# Abuse protection by route

What limits floods, bots and guessing on each route. Details of the login limits are in [auth.md](auth.md#rate-limiting-and-bots); the reasons are in [Allow scripts only by nonce on the pages that need them](decisions/019-allow-scripts-only-by-nonce-on-the-pages-that-need-them.md) and [Guard the login email form with Turnstile and a daily cap](decisions/020-guard-the-login-email-form-with-turnstile-and-a-daily-cap.md).

## Everywhere, before any app code

- **Cloudflare's DDoS protection**: always on for the proxied custom domain. This is what absorbs floods; nothing in the app does.
- **CSRF**: `csrf()` refuses form POSTs from other origins.
- **Security headers**: strict CSP and Permissions-Policy (`presentation/security-headers.ts`). They protect browsers, not against floods.
- **`/styles.css`**, and the message editor's scripts (`/vendor/trix/…`, `/js/message-editor.js`): static assets (`public/`), served by Cloudflare without running the Worker.

## Login (no session needed)

| Route | Protection |
| --- | --- |
| `GET /login` | None needed: renders the form, which carries the Turnstile widget. |
| `POST /login` (sends a code or magic link) | In order: **per-IP limit** (`AUTH_IP_LIMITER`, 10 POSTs a minute, shared with the three routes below) → **Turnstile**, failing closed → (a browser that opened an invite for another address is told so, and nothing is sent or counted) → **3 emails a minute per address** (`LOGIN_EMAIL_LIMITER`) → **5 emails a day per address** (`claimLoginEmail`, D1, counted whether or not an email goes out). |
| `POST /login/verify` (code + name) | **Per-IP limit**, plus the code is **tied to the browser that asked for it**, allows **3 tries**, **expires in 5 minutes** and is single-use. Each new code needs a `POST /login`, so it passes Turnstile and both per-address limits. |
| `GET /auth/continue` (magic-link landing) | None needed: shows a button and doesn't use up the token. |
| `POST /auth/continue` | **Per-IP limit**, plus an unguessable, **single-use, 15-minute** token that can't create accounts. |
| `POST /auth/google` | **Per-IP limit**; Google runs its own bot checks. |
| `/api/auth/callback/google` | No limit of ours: Better Auth checks OAuth state and PKCE, and the flow can only start from `POST /auth/google`. |
| Every other `/api/auth/*` | **Closed (404)**; no work is done. |

## Links that work without a session

| Route | Protection |
| --- | --- |
| `GET /p/:token` (share link), `GET /i/:token` (invite), `GET /o/:token` (organiser invite) | No rate limit. Tokens are 43 random characters, stored hashed, so they can't be guessed. Joining still goes through login, and a share-link join needs a host's approval. |
| `POST /p/:token`, `POST /i/:token`, `POST /o/:token` | Need a session. |

## Logged in

| Route | Protection |
| --- | --- |
| `POST /parties/:id/invites`, `POST /parties/:id/invites/:inviteId/resend` | **5 sends a minute per host** (per account, `INVITE_LIMITER`). |
| `POST /platform/organisers/invite`, `POST /platform/organisers/invites/:inviteId/resend` | The platform owner only (anyone else gets a 404), and the **same per-account budget** as party invites. |
| `POST /parties/:id/messages/:slug` with "Email me a test" | Hosts only. **10 test emails an hour per host** (`message_test_sends`, D1, a guarded insert), each only to the host's own address. |
| Parties, members, leave, share-link changes, party messages (saving, previewing), account, logout | **Session only.** Getting one means passing the login limits above. Every action checks the user's role in that party. |

The invite limit counts **form submissions, not addresses**: one send holds up to 50 addresses (`MAX_INVITES_PER_SEND`), so a host can invite 16 friends in one send, and up to 250 people a minute. A resend covers one invite, so resending to many people at once hits the limit after 5.

## Failures

Every limiter and the Turnstile check **fail closed**: if the check itself errors or times out, the request is refused.

The Turnstile check always asks Cloudflare's siteverify, except that `TURNSTILE_SITEVERIFY_URL` can point it at a fake on **localhost**, for the end-to-end tests ([Test in real browsers with Playwright](decisions/028-test-in-real-browsers-with-playwright.md)). Any other value is ignored, and a deployed Worker can't reach localhost, so the setting can't switch the check off in production.

## Known gaps

- **GET pages have no app-level limit.** A flood of GETs from many IPs is left to Cloudflare's DDoS protection, and the Worker requests are billed. If that becomes a concern, a WAF rate-limiting rule on the zone (the free plan includes one) can cap requests per IP before the Worker runs.
- **Logged-in POSTs other than invites and test emails have no limit.** They need an account and don't send email. Saving or previewing a party message parses up to 64 KB of HTML; that's cheap.
- **Code guessing is bounded, not zero**: 5 codes × 3 tries = 15 guesses a day per address, about 0.5% over a year of nonstop attack against one invited address that hasn't signed up.
