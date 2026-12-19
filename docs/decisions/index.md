---
title: Decisions
has_children: true
---

# Decisions

Why things are the way they are, as [MADR](https://adr.github.io/madr/) architecture decision records. Read the one that covers a design before changing it.

## Adding a decision

- Copy the shape of an existing record: frontmatter (`title`, `parent: Decisions`, `nav_order`, `status`, `date`, `decision-makers`, `consulted`), then *Context and Problem Statement*, *Decision Drivers*, *Considered Options*, *Decision Outcome* (with *Consequences* and *Confirmation*), *Pros and Cons of the Options* and *More Information*.
- Name the file `NNN-verb-rest-of-the-title.md`, with the next serial number, and use that number as its `nav_order`. Headings carry no numbers.
- A small decision that belongs to an existing record goes into it: add to its outcome, give the date and commit in *More Information*, and update its `date`.
- A decision that replaces another: set the old one's `status` to `superseded by [title](file.md)`, and link back from the new one.

## Records

| Record | Last updated |
|---|---|
| [Log in with email codes, magic links or Google](001-log-in-with-email-codes-magic-links-or-google.md) | 2026-12-08 |
| [Serve the app from its own origin](002-serve-the-app-from-its-own-origin.md) | 2026-12-08 |
| [Build authentication on Better Auth behind our own routes](003-build-authentication-on-better-auth-behind-our-own-routes.md) | 2026-12-08 |
| [Separate platform roles from party roles](004-separate-platform-roles-from-party-roles.md) | 2026-12-08 |
| [Show each person only their own pairing](005-show-each-person-only-their-own-pairing.md) | 2026-12-10 |
| [Enforce party rules with guarded SQL and triggers](006-enforce-party-rules-with-guarded-sql-and-triggers.md) | 2026-12-08 |
| [Manage the schema with Drizzle and root-level migrations](007-manage-the-schema-with-drizzle-and-root-level-migrations.md) | 2026-12-08 |
| [Organise code in flat feature folders](008-organise-code-in-flat-feature-folders.md) | 2026-12-19 |
| [Render pages on the server with hono/jsx](009-render-pages-on-the-server-with-hono-jsx.md) | 2026-12-11 |
| [Run tests in workerd with Vitest](010-run-tests-in-workerd-with-vitest.md) | 2026-12-19 |
| [Keep local config in .env with a separate cookie secret](011-keep-local-config-in-env-with-a-separate-cookie-secret.md) | 2026-12-08 |
| [Let people ask to join with a share link](012-let-people-ask-to-join-with-a-share-link.md) | 2026-12-08 |
| [Manage members from the party page](013-manage-members-from-the-party-page.md) | 2026-12-08 |
| [Confirm actions and open menus with popovers](014-confirm-actions-and-open-menus-with-popovers.md) | 2026-12-11 |
| [Invite people by email with expiring links](015-invite-people-by-email-with-expiring-links.md) | 2026-12-11 |
| [Send email through Cloudflare from each party's address](016-send-email-through-cloudflare-from-each-partys-address.md) | 2026-12-08 |
| [Let people link a Google account with another address](017-let-people-link-a-google-account-with-another-address.md) | 2026-12-09 |
| [Delete accounts and parties after typing DELETE](018-delete-accounts-and-parties-after-typing-delete.md) | 2026-12-11 |
| [Allow scripts only by nonce on the pages that need them](019-allow-scripts-only-by-nonce-on-the-pages-that-need-them.md) | 2026-12-11 |
| [Guard the login email form with Turnstile and a daily cap](020-guard-the-login-email-form-with-turnstile-and-a-daily-cap.md) | 2026-12-10 |
| [Validate input with hand-written parsers](021-validate-input-with-hand-written-parsers.md) | 2026-12-10 |
| [Draw names into one secret loop](022-draw-names-into-one-secret-loop.md) | 2026-12-10 |
| [Repair the loop when someone drops out after the draw](023-repair-the-loop-when-someone-drops-out-after-the-draw.md) | 2026-12-10 |
| [Let hosts keep pairs from drawing each other](024-let-hosts-keep-pairs-from-drawing-each-other.md) | 2026-12-10 |
| [Make organisers by invite and give the platform owner an overview](025-make-organisers-by-invite-and-give-the-platform-owner-an-overview.md) | 2026-12-11 |
| [Let hosts write party messages in a rich-text editor](026-let-hosts-write-party-messages-in-a-rich-text-editor.md) | 2026-12-11 |
| [Let hosts change the budget and swap date after the draw](027-let-hosts-change-the-budget-and-swap-date-after-the-draw.md) | 2026-12-11 |
| [Test in real browsers with Playwright](028-test-in-real-browsers-with-playwright.md) | 2026-12-15 |
| [Type-check and lint with Bun](029-type-check-and-lint-with-bun.md) | 2026-12-20 |

## Former decision numbers

Decisions used to be numbered rows in one table (`docs/decisions.md`, removed on 15 December 2026). Older commits, and comments that can't be edited (such as the one in `migrations/0004_santa-takes-over.sql`, which refers to decision #45), use those numbers. Each now lives here:

| Former # | Record |
|---|---|
| 1 | [Log in with email codes, magic links or Google](001-log-in-with-email-codes-magic-links-or-google.md) |
| 2 | [Serve the app from its own origin](002-serve-the-app-from-its-own-origin.md) |
| 3 | [Log in with email codes, magic links or Google](001-log-in-with-email-codes-magic-links-or-google.md) |
| 4 | [Log in with email codes, magic links or Google](001-log-in-with-email-codes-magic-links-or-google.md) |
| 5 | [Build authentication on Better Auth behind our own routes](003-build-authentication-on-better-auth-behind-our-own-routes.md) |
| 6 | [Build authentication on Better Auth behind our own routes](003-build-authentication-on-better-auth-behind-our-own-routes.md) |
| 7 | [Separate platform roles from party roles](004-separate-platform-roles-from-party-roles.md) |
| 8 | [Separate platform roles from party roles](004-separate-platform-roles-from-party-roles.md) |
| 9 | [Separate platform roles from party roles](004-separate-platform-roles-from-party-roles.md) |
| 10 | [Show each person only their own pairing](005-show-each-person-only-their-own-pairing.md) |
| 11 | [Enforce party rules with guarded SQL and triggers](006-enforce-party-rules-with-guarded-sql-and-triggers.md) |
| 12 | [Enforce party rules with guarded SQL and triggers](006-enforce-party-rules-with-guarded-sql-and-triggers.md) |
| 13 | [Manage the schema with Drizzle and root-level migrations](007-manage-the-schema-with-drizzle-and-root-level-migrations.md) |
| 14 | [Manage the schema with Drizzle and root-level migrations](007-manage-the-schema-with-drizzle-and-root-level-migrations.md) |
| 15 | [Organise code in flat feature folders](008-organise-code-in-flat-feature-folders.md) |
| 16 | [Organise code in flat feature folders](008-organise-code-in-flat-feature-folders.md) |
| 17 | [Render pages on the server with hono/jsx](009-render-pages-on-the-server-with-hono-jsx.md) |
| 18 | [Run tests in workerd with Vitest](010-run-tests-in-workerd-with-vitest.md) |
| 19 | [Keep local config in .env with a separate cookie secret](011-keep-local-config-in-env-with-a-separate-cookie-secret.md) |
| 20 | [Keep local config in .env with a separate cookie secret](011-keep-local-config-in-env-with-a-separate-cookie-secret.md) |
| 21 | [Build authentication on Better Auth behind our own routes](003-build-authentication-on-better-auth-behind-our-own-routes.md) |
| 22 | [Organise code in flat feature folders](008-organise-code-in-flat-feature-folders.md) |
| 23 | [Let people ask to join with a share link](012-let-people-ask-to-join-with-a-share-link.md) |
| 24 | [Let people ask to join with a share link](012-let-people-ask-to-join-with-a-share-link.md) |
| 25 | [Let people ask to join with a share link](012-let-people-ask-to-join-with-a-share-link.md) |
| 26 | [Log in with email codes, magic links or Google](001-log-in-with-email-codes-magic-links-or-google.md) |
| 27 | [Manage members from the party page](013-manage-members-from-the-party-page.md) |
| 28 | [Manage members from the party page](013-manage-members-from-the-party-page.md) |
| 29 | [Confirm actions and open menus with popovers](014-confirm-actions-and-open-menus-with-popovers.md) |
| 30 | [Invite people by email with expiring links](015-invite-people-by-email-with-expiring-links.md) |
| 31 | [Invite people by email with expiring links](015-invite-people-by-email-with-expiring-links.md) |
| 32 | [Invite people by email with expiring links](015-invite-people-by-email-with-expiring-links.md) |
| 33 | [Send email through Cloudflare from each party's address](016-send-email-through-cloudflare-from-each-partys-address.md) |
| 34 | [Send email through Cloudflare from each party's address](016-send-email-through-cloudflare-from-each-partys-address.md) |
| 35 | [Send email through Cloudflare from each party's address](016-send-email-through-cloudflare-from-each-partys-address.md) |
| 36 | [Let people link a Google account with another address](017-let-people-link-a-google-account-with-another-address.md) |
| 37 | [Let people link a Google account with another address](017-let-people-link-a-google-account-with-another-address.md) |
| 38 | [Delete accounts and parties after typing DELETE](018-delete-accounts-and-parties-after-typing-delete.md) |
| 39 | [Allow scripts only by nonce on the pages that need them](019-allow-scripts-only-by-nonce-on-the-pages-that-need-them.md) |
| 40 | [Guard the login email form with Turnstile and a daily cap](020-guard-the-login-email-form-with-turnstile-and-a-daily-cap.md) |
| 41 | [Guard the login email form with Turnstile and a daily cap](020-guard-the-login-email-form-with-turnstile-and-a-daily-cap.md) |
| 42 | [Validate input with hand-written parsers](021-validate-input-with-hand-written-parsers.md) |
| 43 | [Draw names into one secret loop](022-draw-names-into-one-secret-loop.md) |
| 44 | [Draw names into one secret loop](022-draw-names-into-one-secret-loop.md) |
| 45 | [Repair the loop when someone drops out after the draw](023-repair-the-loop-when-someone-drops-out-after-the-draw.md) |
| 46 | [Draw names into one secret loop](022-draw-names-into-one-secret-loop.md) |
| 47 | [Repair the loop when someone drops out after the draw](023-repair-the-loop-when-someone-drops-out-after-the-draw.md) |
| 48 | [Repair the loop when someone drops out after the draw](023-repair-the-loop-when-someone-drops-out-after-the-draw.md) |
| 49 | [Let hosts keep pairs from drawing each other](024-let-hosts-keep-pairs-from-drawing-each-other.md) |
| 50 | [Let hosts keep pairs from drawing each other](024-let-hosts-keep-pairs-from-drawing-each-other.md) |
| 51 | [Repair the loop when someone drops out after the draw](023-repair-the-loop-when-someone-drops-out-after-the-draw.md) |
| 52 | [Show each person only their own pairing](005-show-each-person-only-their-own-pairing.md) |
| 53 | [Allow scripts only by nonce on the pages that need them](019-allow-scripts-only-by-nonce-on-the-pages-that-need-them.md) |
| 54 | [Make organisers by invite and give the platform owner an overview](025-make-organisers-by-invite-and-give-the-platform-owner-an-overview.md) |
| 55 | [Make organisers by invite and give the platform owner an overview](025-make-organisers-by-invite-and-give-the-platform-owner-an-overview.md) |
| 56 | [Invite people by email with expiring links](015-invite-people-by-email-with-expiring-links.md) |
| 57 | [Let hosts write party messages in a rich-text editor](026-let-hosts-write-party-messages-in-a-rich-text-editor.md) |
| 58 | [Let hosts write party messages in a rich-text editor](026-let-hosts-write-party-messages-in-a-rich-text-editor.md) |
| 59 | [Allow scripts only by nonce on the pages that need them](019-allow-scripts-only-by-nonce-on-the-pages-that-need-them.md) |
| 60 | [Let hosts write party messages in a rich-text editor](026-let-hosts-write-party-messages-in-a-rich-text-editor.md) |
| 61 | [Let hosts change the budget and swap date after the draw](027-let-hosts-change-the-budget-and-swap-date-after-the-draw.md) |
| 62 | [Render pages on the server with hono/jsx](009-render-pages-on-the-server-with-hono-jsx.md) |
| 63 | [Confirm actions and open menus with popovers](014-confirm-actions-and-open-menus-with-popovers.md) |
| 64 | [Delete accounts and parties after typing DELETE](018-delete-accounts-and-parties-after-typing-delete.md) |
| 65 | [Test in real browsers with Playwright](028-test-in-real-browsers-with-playwright.md) |
| 66 | [Test in real browsers with Playwright](028-test-in-real-browsers-with-playwright.md) |
