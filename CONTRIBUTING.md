# Contributing

Thanks for wanting to help. Secret Santa is a small app that one person maintains in their spare time, so the best contributions are focused: a bug fix, a test, a clearer page, or a feature that's been agreed in an issue first.

**Found a security problem?** Don't open an issue. Report it privately, as [SECURITY.md](SECURITY.md) explains.

Everyone taking part, in issues, pull requests and reviews, follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Before you start

- **Bugs:** open an issue with what you did, what you expected and what happened instead. A failing test is the best bug report there is.
- **Features and design changes:** open an issue first and describe the problem, not just the solution. The app keeps its scope small on purpose, and a pull request for a feature nobody agreed to may be declined, however good the code.
- **Small fixes** (typos, docs, an obvious bug with a test) can go straight to a pull request.

Check [docs/roadmap.md](docs/roadmap.md) for what's planned and what's still an open question, and [docs/decisions/](docs/decisions/index.md) for why things are as they are. If a change goes against a recorded decision, say why in the issue.

## Setting up

You need Bun 1.5 or later, and Node for the end-to-end tests. [docs/development.md](docs/development.md) has the full setup; in short:

```sh
bun install
cp .env.example .env          # then fill it in, as development.md explains
bun run cf-typegen
bun run db:migrate:local
bun run dev                   # http://localhost:8787
```

Email goes to the terminal locally, so you can log in without a real mailbox. You don't need a Cloudflare account to develop or run the tests.

## How the code is laid out

Start with [ARCHITECTURE.md](ARCHITECTURE.md) for the layers and folders, then [.agents/docs/conventions.md](.agents/docs/conventions.md) for how to write a use case, a route and a view. Use the words in [GLOSSARY.md](GLOSSARY.md): a **party** has **hosts** and **guests**, and the **draw** gives each person a **recipient**.

These rules hold everywhere. A pull request that breaks one needs a very good reason, given up front:

- **Nobody sees a pairing but their own.** Pages, emails and logs show only the recipient of the person looking. See [docs/product-rules.md](docs/product-rules.md).
- **Features don't import from each other.** Only `src/index.tsx` wires them together; `bun run lint` checks this.
- **Joining, locking, and drawing use guarded SQL or `db.batch()`**, never a check followed by a write.
- **Applied migrations and the generated `auth-schema.ts` are never edited.** A schema change is a new migration ([docs/data-model.md](docs/data-model.md)).
- **No secrets in the repository**: not in `wrangler.jsonc`, and never `.env`.
- **The code runs on Cloudflare's runtime (workerd), not Bun**, so no `Bun.*` APIs in `src/`.
- **Logs hold IDs, never names, email addresses or pairings** ([docs/logging.md](docs/logging.md)).

## Tests

Every change in behaviour comes with a test. [docs/testing.md](docs/testing.md) says what to test at each layer.

Before you open a pull request, these must pass (lint fails on warnings too):

```sh
bun fmt
bun run typecheck && bun run lint && bun run test
```

CI runs the tests with coverage, and fails if statements, branches, functions or lines drop below 95%. So test the error paths too: the refusals and mistakes people can reach, through HTTP as they would. Run `bun run test:coverage` to check, and open `.wrangler/coverage/index.html` to see what isn't covered.

If you changed a page, also run the end-to-end tests, which drive Chromium, Firefox and WebKit on port 8788:

```sh
bunx playwright install chromium firefox webkit   # once per machine
bun run test:e2e
```

## Pull requests

- Branch from `trunk`, and open the pull request against `trunk`.
- Keep it to one change. A refactor and a feature are two pull requests.
- Say what changed and why, and link the issue. For a page change, a screenshot helps.
- Update the docs your change makes wrong, in the same pull request.
- New source files start with the licence header the others carry.

CI runs the same checks, plus a secrets scan, a SAST scan and a licence check on dependencies. A pull request is merged once CI passes and the change has been reviewed.

### Commit messages

Commits follow [Gitmoji](https://gitmoji.dev) and [the seven rules of a great commit message](https://chris.beams.io/git-commit#seven-rules): an emoji, then a capitalised subject in the imperative, under 50 characters with no full stop, then a blank line and a body wrapped at 72 that says what changed and why. Put code terms in backticks. For example:

```
🐛 Unwrap `<constructor>` in party messages

The sanitiser looked up each tag in `KEPT`, a plain object, so
`<constructor>` found the built-in `constructor` and was kept as
`<function Object() { [native code] }>`. It was never exploitable (the
text is fixed, and the strict policy blocks scripts), but it broke the
promise that only kept tags come out, and the markup reached emails.
Only `KEPT`'s own keys count now, as with the named entities.
```

## Licence

Secret Santa is licensed under the [GNU Affero General Public License, version 3 or later](LICENSE). By contributing, you agree that your contribution is licensed under the same terms. A new dependency must have a licence that [.github/grant.yaml](.github/grant.yaml) allows.
