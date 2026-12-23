# Conventions

## Inside a feature folder

Feature folders are flat: no `application/` or `presentation/` subfolders. A file's role comes from its name:

| File | Role | May import |
|---|---|---|
| `routes.tsx` | HTTP: parse and validate input, call a use case, render or redirect | anything in its feature; top-level `domain/`, `application/`, `infrastructure/`, `presentation/` |
| `views.tsx` (split into `*-views.tsx` when it grows) | `hono/jsx` pages | `presentation/views/` |
| Adapters that read cookies or headers (e.g. `sign-up-policy.ts`) | presentation | same as `routes.tsx` |
| **Use cases**, named verb-first (`start-login.ts`, `lock-party.ts`) | application | pure rule files in its feature; top-level `domain/`, `application/` and `infrastructure/`. **Never** `hono` or `presentation/` |
| **Pure rules**, named as nouns (`shuffle.ts`) | domain | top-level `domain/` only |
| `*.test.ts` | tests, next to the file they test | anything |

Example, once built:

```
features/draw/
  routes.tsx  views.tsx
  lock-party.ts  unlock-party.ts  run-draw.ts  get-my-recipient.ts
  shuffle.ts  shuffle.test.ts  run-draw.test.ts
```

## Use cases

- Signature: `export async function lockParty(deps, actor, input)`.
  - `deps`: `db` plus any interfaces (mailer, clock).
  - `actor`: the logged-in user (`Actor`, `{ id, role }`); routes get it from `currentActor(c)`. Omit it for use cases without one, e.g. `startLogin(deps, input)`.
  - `input`: already validated by the route.
- **Expected failures are return values**, not exceptions: `Result<T, E>` from `domain/types.ts`, i.e. `{ ok: true, value }` or `{ ok: false, error: 'party_not_open' }`. Reuse the database triggers' `RAISE` codes where they overlap. Routes map them to responses.
- **Authorisation lives in the use case** (e.g. `requirePartyRole` from `application/`), so it holds whatever calls it. Middleware like `requireUser` is only a first gate.
- Use Drizzle directly (no repositories). For join, lock and draw, use the guarded statements in [data-model.md](../../docs/data-model.md#guarded-statements-race-safe-state-changes).

## Routes and views

- Each feature exports one `Hono<AppEnv>` sub-app from `routes.tsx`, mounted in `src/index.tsx`.
- Forms `POST`; success answers with a `303` redirect, so refreshing the page it lands on reloads it instead of posting again. Pass any user-supplied redirect through `safeNext()`. Something to show once on that page (a new share link) goes in a short-lived signed cookie that the page clears when it reads it (`presentation/cookies.ts`), never in the URL. Rendering straight from the `POST` is for refusals that change nothing (form errors, "party not found"), where a resend only shows the same answer.
- **Validating input:** hand-written parsers, one per form, next to the route (`party-details.ts`, `email-list.ts`, `code-form.ts`); they return values or per-field errors. Read form fields with `formString()`, so a missing or repeated field is `''`. Any free text other people see (a person's or party's name) goes through `oneLine()` / `personName()` (`domain/text.ts`) and is counted in characters with `charCount()`. Addresses: `looksLikeEmail()`, then `normalizeEmail()`. Choices from a form are an allowlist (`role === 'owner' ? 'owner' : 'guest'`), and numbers from a query are whole and clamped. Ids from the URL need no format check: they're bound parameters, and one that matches nothing is a 404. Bodies over 64 KB are refused in `src/index.tsx`. See [Validate input with hand-written parsers](../../docs/decisions/021-validate-input-with-hand-written-parsers.md) for why there's no schema library.
- Read the current user from `c.var.user`, the database from `c.var.db`, Better Auth from `c.var.auth`, the mailer from `c.var.mailer` (sends after the response, via `waitUntil`).
- Views are wrapped in `Layout`. No client framework, and JS only as a small, optional extra: by default the CSP (`presentation/security-headers.ts`) allows no scripts at all. A page that needs a script renders it inline with a fresh nonce and sets `inlineScriptCsp(nonce)` on every response that shows it (see `detailsPage()` in `features/parties/routes.tsx`). The page must still work without it. The one bigger script, the party message editor (Trix), is a file in `public/` loaded by nonce with `editorCsp(nonce)` (see `editorPage()`); without it, the page falls back to a plain text box.
- **HTML from users** (party messages) only ever goes through `parseMessageHtml()` (`infrastructure/content/sanitise.ts`) on the way in and again on the way out, then `raw()` in a view. Never put other user HTML in a page or an email.
- Styles go in `public/styles.css`, never in a `<style>` element or a `style=` attribute: the CSP allows styles only from that file. (hono/jsx would also escape `>` inside `<style>`, which breaks the selector.)
- **Confirming an action:** a `<dialog popover>` opened by `popovertarget` (no JS), plus a link to a confirmation page for browsers without the Popover API; CSS swaps them with `@supports selector(:popover-open)` (`.with-popover` / `.without-popover` in the layout). Example: `LeaveControl` in `features/parties/views.tsx`.
- **Menus of actions:** `Menu` (`presentation/views/menu.tsx`): a button that opens a `popover` of `<a>`s and `<form>`s with one submit button each, no JS. It opens under the button where the browser has CSS anchor positioning, and in the middle of the screen where it doesn't; without the Popover API its items show inline. Give each a unique `id`, and a `title` when the label is a symbol (`⋯`). Examples: the account menu in the layout's header, the People list in `features/parties/views.tsx`.
- Never show other members' email addresses on guest-facing pages; show names.

## Types

- Branded IDs (`UserId`, `PartyId`, `InviteId`): cast only at boundaries (ID generators, Drizzle `.$type<>()`, reading the session).
- Statuses and roles come from the `as const` tuples in `src/domain/types.ts`; don't repeat string literals elsewhere.

## Style

- Files kebab-case (`bun run lint` checks). One use case per file.
- Australian/British English in user-facing text and docs ("organiser", "authorise").
- Comments explain *why*. Keep existing ones accurate when you change code.
- Logs never hold secrets or personal data: no tokens, codes, links, cookies, email subjects or bodies (a code's subject is the code), and no addresses. Log what kind of thing failed (`email.kind`) and the error. Security and audit events go through `audit()` / `logEvent()`; see [logging.md](../../docs/logging.md).

## Adding a use case

1. Find the rule in [product-rules.md](../../docs/product-rules.md). If it isn't there, ask.
2. Schema change? Edit `src/infrastructure/data/schema.ts` → `bunx drizzle-kit generate --name=<kebab-case>` → review the SQL → `bun run db:migrate:local`. See [data-model.md](../../docs/data-model.md#migrations-workflow).
3. Write the use case and its tests in `src/features/<feature>/`.
4. Add the route and view. New feature? Mount its routes in `src/index.tsx`.
5. `bun run typecheck && bun run lint && bun run test`, then try it in `bun run dev`.
6. Tick it off in [roadmap.md](../../docs/roadmap.md); record any design decision as a record in [decisions/](../../docs/decisions/index.md).
