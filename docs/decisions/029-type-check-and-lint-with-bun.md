---
title: Type-check and lint with Bun
parent: Decisions
nav_order: 29
status: accepted
date: 2026-12-20
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Type-check and lint with Bun

## Context and Problem Statement

`bun run typecheck` ran `tsc` from the `typescript` package (7.0.2): `tsc --noEmit && tsc -p tests/e2e`. Nothing linted the code. The layer rules in [ARCHITECTURE.md](../../ARCHITECTURE.md), hard rule 1 among them (features never import from each other), were checked only in code review, with `dependency-cruiser` rules on the roadmap.

On 11 December 2026 `bun lint` was tried, and it wasn't there. Bun's docs described a linter, but no release had shipped it: the installed Bun, 1.4.5, had none. Linting was put off rather than adding another tool for the meantime.

Bun 1.5.0 ships both. `bun check` is a type checker with TypeScript 7.1.2 built in, and it reports the same errors as `tsc`. `bun lint` runs ESLint's and typescript-eslint's rules, rules that need type information, and plugins, configured in `bunfig.toml`. Should the project type-check and lint with Bun? If so, which rules should it run, and what happens to the `typescript` package?

## Decision Drivers

- One toolchain: Bun already installs packages, runs scripts and formats the code (`bun fmt`).
- Type errors must match `tsc`'s, and what the editor shows.
- Lint should catch real bugs, such as dropped promises and unchecked `any`, which only rules with type information can find.
- Hard rule 1 and the layer rules should be checked by a tool, not only in review.
- Lint must pass with zero warnings, so every rule has to fit this code: a Worker, pages rendered on the server with hono/jsx, Vitest in workerd, and one plain browser script.
- "No `Bun.*` APIs" (the code runs on workerd) must stay enforced.

## Considered Options

For type-checking:

- Keep `tsc`
- `bun check`

For the `typescript` package:

- Remove it
- Keep it at 7.0.2
- Upgrade it to 7.1.2, the version inside `bun check`

For linting:

- No linter, as since 11 December
- oxlint under a `lint` script (suggested on 11 December, while Bun had no linter)
- `bun lint`, with type-aware rules

For the layer rules:

- Code review only
- `dependency-cruiser`, the roadmap item
- `bun lint`'s `import/no-restricted-paths`

For which rules to run:

- Bun's defaults: ESLint's and typescript-eslint's recommended rules, plus typescript-eslint's type-checked recommended set
- The defaults, plus named rules and plugins that fit this code
- The defaults, plus whole categories (`correctness`, `suspicious`, `pedantic`, `style`, `restriction`)

## Decision Outcome

Chosen options: "`bun check`", "upgrade to 7.1.2", "`bun lint`, with type-aware rules", "`import/no-restricted-paths`" and "the defaults, plus named rules and plugins that fit", because they make Bun the one tool for checking the code, keep the editor in step with the check, and enforce the layers inside a linter that runs anyway, without the noise of rules written for other kinds of project.

### Type-checking

- `bun run typecheck` is `bun check && bun check -p tests/e2e`. On a planted error it reported the same as `tsc`. It checks the app's 178 files in about 0.3 seconds.
- The script keeps the name `typecheck`. `bun check` runs a `package.json` script named `check` if there is one, and older Bun versions loop when that script calls `bun check`.
- Bun's own types aren't installed, so `Bun.*` in app code still fails the check, as it did under `tsc`. The plain-JavaScript stand-in for `bun test` is still skipped (see [Run tests in workerd with Vitest](010-run-tests-in-workerd-with-vitest.md)).
- The `typescript` package stays, upgraded to 7.1.2. Nothing else needs it (`bun why typescript` shows only this project), but the editor type-checks with it. Kept at `bun check`'s version, the editor and the check report the same errors. Without it, VS Code would fall back to its bundled TypeScript, whatever version that is. In VS Code, choose **TypeScript: Select TypeScript Version → Use Workspace Version** once.

### Linting

- `bun run lint` is `bun lint --max-warnings=0`, so warnings fail it too. `bun lint --fix` fixes what it can.
- The `[lint]` section of `bunfig.toml`:
  - `typeAware = true`, which adds typescript-eslint's type-checked recommended rules: `no-floating-promises`, `no-misused-promises`, `await-thenable`, the `no-unsafe-*` rules and others. With the defaults, 42 typescript-eslint rules run. Bun's rule docs call these rules "off by default", meaning without `typeAware`; `bun lint --doctor -f json` lists the rules that actually run.
  - The generated files are ignored: `worker-configuration.d.ts` and `auth-schema.ts`.
  - Each file is checked with its nearest `tsconfig.json`, as an editor would, so `tests/e2e/` gets Node's and the DOM's types.
  - `@typescript-eslint/require-await` is off. Async methods here implement interfaces that return a promise (`Mailer.send`, Better Auth's hooks). Without `async`, a throw would escape as an exception instead of a rejected promise.
  - `no-control-regex` is turned off on one line in `sanitise.ts`, whose regex matches control characters on purpose.
- Rules added to the defaults:
  - `import/no-restricted-paths` has one zone per feature, so features can't import each other (hard rule 1), and one per top-level folder, matching the table in ARCHITECTURE.md. Each error says which rule was broken. Test files are exempt (the zones target `!(*.test).{ts,tsx}`), because an integration test may use another feature to set up what it tests.
  - `import`: `no-cycle`, `no-duplicates`, `no-self-import` and `no-useless-path-segments`.
  - `unicorn/filename-case` keeps file names kebab-case, as [conventions.md](../../.agents/docs/conventions.md) asks.
  - Four more unicorn rules, as warnings (which still fail `bun run lint`):
    - `no-await-in-promise-methods`: an `await` inside `Promise.all([...])` runs the work one after another instead of at the same time.
    - `no-single-promise-in-promise-methods`: one promise needs no `Promise.all`.
    - `no-invalid-remove-event-listener`: removing a function written inline removes nothing, since it's a new function.
    - `prefer-string-replace-all`: `replaceAll` says "every match" without relying on a regex's `g` flag. Its 44 hits were fixed automatically.
  - Four typescript-eslint rules beyond the type-checked recommended set, as warnings:
    - `return-await`: inside a `try`, `return promise` without `await` skips the `catch` and `finally` if the promise rejects.
    - `no-deprecated`: flags deprecated APIs as they appear, for example after upgrading Hono or Better Auth.
    - `prefer-nullish-coalescing`: `||` treats `0` and `''` as missing (a budget of 0); `??` doesn't.
    - `use-unknown-in-catch-callback-variable`: the error in `.catch((err) => …)` is `unknown`, not `any`. Its one hit, in `email/index.ts`, was fixed.
    - `no-confusing-void-expression`, with `ignoreArrowShorthand = true`: using the result of something that returns nothing (`const x = clearCookie(c)`) is flagged, while arrows without braces, like `(c) => clearCookie(c, CODE)`, are allowed. With that option it has no findings; without it, it flagged 7 such arrows.
    - `prefer-optional-chain`, for style: `a?.b` rather than `a && a.b`. Its 2 hits were rewritten by hand; in `drawLoopAvoiding`, `order?.map(…) ?? null` keeps the `null` the function returns.
  - Sixteen of oxc's bug-pattern rules, as warnings, none with findings: code that can't do what it looks like.
    - `no-accumulating-spread`: `[...all, item]` or `{ ...acc, [k]: v }` in a loop or `reduce` copies everything on every pass, so the work grows with the square of the list. Of all the rules here, it has the clearest effect on performance.
    - `bad-replace-all-arg` and `bad-match-all-arg`: a regex without its `g` flag, which makes `replaceAll` and `matchAll` throw when they run. It catches at lint time what `prefer-string-replace-all` relies on.
    - `missing-throw`: `new Error(…)` without `throw`.
    - Comparisons: `bad-comparison-sequence` (`a < b < c`), `bad-object-literal-comparison` (`x === {}`), `bad-char-at-comparison` (`s.charAt(0) === 'ab'`), and `const-comparisons` and `double-comparisons`, for comparisons that are always true or always false, or can be one.
    - Slips: `bad-min-max-func` (a clamp that always gives one value), `bad-bitwise-operator` (`title | "Untitled"`, where `||` was meant), `erasing-op` (`x * 0`), `misrefactored-assign-op` (`a += a + b`), `number-arg-out-of-range` (`toString(37)`), `uninvoked-array-callback` (`new Array(5).map(…)`, whose callback never runs) and `bad-array-method-on-arguments`.
  - `@typescript-eslint/switch-exhaustiveness-check`, for the `kind` and `status` unions. `considerDefaultExhaustiveForUnions` is on, so a `default` counts as handling the rest; the three switches it found all had one.
  - Vitest's `valid-expect`, `no-focused-tests`, `no-identical-title`, `no-duplicate-hooks`, `valid-describe-callback` and `valid-title`. `valid-expect` has `maxArgs = 2`, because Vitest accepts `expect(value, message)`; without it, the rule flags 34 correct calls.
  - All 36 `jsx-a11y` rules. The pages are JSX rendered on the server, so this checks accessibility as the code is written, alongside the axe checks in the end-to-end tests. Each rule is listed by name: Bun can't turn a whole plugin on with one line, since `"plugin/*"` can only turn one off.
- Lint joins type-checking and the tests in the checks before finishing (`bun run typecheck && bun run lint && bun run test` in AGENTS.md) and before each deploy.

### Consequences

- Good, because type-checking and linting need no tool beyond Bun. The `typescript` package is kept for the editor only.
- Good, because the type-aware rules found real problems at once: 75 on the first run. The ones that mattered:
  - `sendMagicLink` dropped the promise for the email it sends, while `sendCode` returned it.
  - The end-to-end tests' fake siteverify server had an async handler, and Node ignores the promise a handler returns, so a failure went unhandled. It now answers 500.
  - The join cookie and Google's ID token were used as parsed JSON without checks. Both are now parsed as `unknown` and checked, and the cookie gives back a fresh `{ kind, token }`, so nothing else it holds gets through.
- Good, because hard rule 1 and the layer table are enforced, and the roadmap's `dependency-cruiser` item is done without another tool.
- Good, because `jsx-a11y` replaced the editor notice's `<p role="status">` with `<p><output>`, HTML's own element with that role.
- Bad, because Bun 1.5 or later is now needed: older versions have no `check` or `lint`. [development.md](../development.md) says so, and CI pins Bun with `"packageManager": "bun@1.5.0"` in `package.json`.
- Bad, because Bun's lint config has no per-file settings. Rules can't be relaxed for tests, so tests cast Vitest's `any`-typed matchers to what they stand in for (`expect.any(Date) as Date`). For the same reason, the `node` plugin, which would suit `scripts/` and `tests/e2e/`, can't be turned on for those folders alone.
- Bad, because inside a feature the layer is decided by file names, which the zones can't see. Code review still checks that a use case doesn't import `hono` or `presentation/`.
- Neutral, because the `typescript` package has to be kept at `bun check`'s version by hand when Bun is upgraded.

### Confirmation

- `bun run typecheck && bun run lint && bun run test` must pass before finishing (AGENTS.md). The CI workflow runs type-checking, and lint with `bun fmt --check`, on every push and pull request.
- When this was adopted:
  - A planted type error and a planted lint warning each made its script exit 1.
  - One planted violation of each added rule was reported, so no rule is silently ignored because of a misspelt name.
  - The layer zones caught both planted violations: `parties` importing `draw`, and `domain/` importing `presentation/`.
- A planted `Bun.version` in `src/` fails `bun check`, and a planted type error in the plain-JavaScript stand-in for `bun test` doesn't (checked on 20 December 2026).

## Pros and Cons of the Options

### Keeping `tsc`

- Good, because it's the reference implementation.
- Bad, because it's a second tool for what Bun now does, with the same results.

### Removing `typescript`

- Good, because it's one devDependency fewer.
- Bad, because the editor would use its own bundled TypeScript, which may report different errors from `bun check`.

### Keeping `typescript` at 7.0.2

- Bad, because the editor and `bun check` could disagree.

### No linter

- Bad, because dropped promises and unchecked `any` go unnoticed: the first run found 75 problems.
- Bad, because the layer rules stay a matter of review.

### oxlint under a `lint` script

- Good, because it was available on 11 December, when Bun had no linter.
- Bad, because it's another dependency and config, to be replaced once Bun's linter shipped.

### `dependency-cruiser`

- Good, because it's built for dependency rules.
- Bad, because it's another tool and config, for rules `import/no-restricted-paths` covers inside the linter that runs anyway.

### Whole categories

- Bad, because `correctness` and `suspicious` mix good rules with false positives here. For example, `no-misused-spread` flags `[...line]`, which counts code points on purpose, and Vitest's rules get applied to the browser script.
- Bad, because `pedantic`, `style` and `restriction` report 1,446, 9,620 and 2,786 problems. They're matters of taste, like "no ternaries" or "sort keys", and some clash with `bun fmt`.

### Plugins and rules left out

Each was turned on in a scratch copy and its findings counted.

| Left out | Why |
| --- | --- |
| `react`, `react-perf` | hono/jsx uses HTML's attribute names, so `react/no-unknown-property` flags every `class` and `for`: 225 false positives. The perf rules assume components re-render in the browser; these pages are rendered once, on the server. OpenGrep's React security rules run in CI instead. |
| `nextjs`, `jest`, `prettier` | Not used: the app has Hono, Vitest and `bun fmt`. |
| `bun:test` | Only the stand-in for `bun test` uses it, and its rules already run there by default. |
| `node` | It treats the Worker and the browser script as Node code: 173 false hits. It would suit only `scripts/` and `tests/e2e/`, and the config can't limit it to those folders. |
| The rest of `oxc` | All 27 rules were run on 20 December 2026: 4 fired, with 800 findings. `no-async-await` (603), `no-optional-chaining` (129) and `no-rest-spread-properties` (64) ban modern syntax, for code that must run on old engines; this code targets ESNext. `no-map-spread`'s 4 hits turn short lists of database rows into what a page shows, where copying costs next to nothing and changing rows in place would be harder to follow. Of the rules with no findings, `branches-sharing-code`, `no-barrel-file`, `approx-constant`, `only-used-in-recursion`, `no-const-enum` and `no-this-in-exported-function` are style or don't apply, and `no-async-endpoint-handlers` is written for Express, whose handlers Hono's aren't. |
| `promise` | 11 problems, mostly style. |
| `json`, `markdown` | Both refuse to run without an `eslint.config.js`. |
| `bun/no-side-effects-on-import` | 140 hits, nearly all from the editor script, which is wrapped in a function that runs as it loads. |
| The rest of `unicorn` | All 138 rules were run on 20 December 2026: 34 fired, with 757 findings and no bugs. The biggest were `no-null` (190: the DOM, SQL `NULL` and Drizzle all use `null`), `no-await-expression-member` (177, nearly all in tests), `max-nested-calls` (145, ordinary Drizzle queries), `switch-case-braces` (36; `no-case-declarations` already catches the bug it guards against) and `no-array-sort` (34, nearly all in tests). `prefer-code-point`'s 5 hits all turn bytes into base64 and back, where `charCodeAt` and `fromCharCode` are right. Of the rules with no findings, those that catch bugs could be added as guards later. |
| The rest of typescript-eslint | All 86 rules outside the defaults that aren't deprecated were run on 20 December 2026: 34 fired, with 3,186 findings. The biggest clash with the code's own conventions: `no-magic-numbers` (911: limits, HTTP statuses, money in cents), `prefer-readonly-parameter-types` (781), `explicit-function-return-type` (405), `naming-convention` (288), `promise-function-async` (154) and `strict-boolean-expressions` (91). `no-unnecessary-condition` (7) would do harm: it flags `if (!updated)` after a guarded `UPDATE … RETURNING`, where the types say the row is always there but it isn't when the guard matches nothing (hard rule 8). `consistent-return`'s 12 hits are Hono middleware, which returns a response or calls `next()`, and error mappers whose switches already handle every case. |
| `bun/no-cast-to-brand` | 17 hits, all where an ID from the URL becomes a branded ID (`PartyId`, `UserId`). Those casts are by design: IDs from the URL need no format check, since they're bound parameters and one that matches nothing is a 404, and branded IDs are cast only at boundaries ([conventions.md](../../.agents/docs/conventions.md)). |

## More Information

- 11 December 2026: `bun lint` was tried on Bun 1.4.5 and found missing; `bun <name>` fell back to a `package.json` script of that name, and there was none. The options were to wait for a release, to switch to Bun's canary channel (which changes Bun for every project on the machine), or to lint with oxlint under a `lint` script for now. Linting was put off.
- 19 December 2026, after Bun 1.5.0 was released and installed:
  - TypeScript upgraded to 7.1.2 (`5a91929`). Removing it was considered first; it was kept for the editor.
  - Type-checking moved from `tsc` to `bun check` (`c639acf`).
  - The type-aware rules' first findings fixed (`c3509ce`), and `bun lint` adopted with Bun's defaults and type-aware rules (`00b216b`).
  - Bun's list of lint rules (bun.com/docs/lint/rules) reviewed plugin by plugin. The layer zones, the `import` rules, `filename-case`, `switch-exhaustiveness-check`, the Vitest rules and `jsx-a11y` adopted, and their two findings fixed (`95f1cf0`). The roadmap's `dependency-cruiser` item was ticked off.
  - The same afternoon, the CI workflow (`ba4a04c`) began running type-checking and lint, with Bun pinned by `packageManager`.
- 20 December 2026: confirmed that `bun check` still rejects `Bun.*` in app code and skips the stand-in for `bun test`.
- 20 December 2026: the plugin review on 19 December had tried only a few unicorn rules (`unicorn/*` can only turn the plugin off, so each rule must be named). All 138 were then run. Four were added as warnings: `no-await-in-promise-methods`, `no-single-promise-in-promise-methods` and `no-invalid-remove-event-listener` as guards with no findings, and `prefer-string-replace-all`, whose 44 hits were fixed automatically. Performance was weighed: only `no-await-in-promise-methods` affects it much, by keeping independent work concurrent.
- 20 December 2026: the same gap held for typescript-eslint, whose rules outside the defaults had been seen only as part of whole categories. All were run, and four added as warnings: `return-await`, `no-deprecated` and `prefer-nullish-coalescing` as guards with no findings, and `use-unknown-in-catch-callback-variable`, with one hit fixed. This also corrected the description of the defaults, which had said they include every type-aware rule. Then `no-confusing-void-expression` (arrows without braces allowed) and `prefer-optional-chain` were added as warnings too.
- 20 December 2026: oxc had the same gap. The 19 December finding that its bug-pattern rules found nothing came from a run that had failed on the `oxc/*` wildcard. All 27 were run: 16 bug-pattern rules were added as warnings, with no findings, and the restriction rules and `no-map-spread` left out.
- Related: [Organise code in flat feature folders](008-organise-code-in-flat-feature-folders.md), whose layer rules lint now checks; [Run tests in workerd with Vitest](010-run-tests-in-workerd-with-vitest.md), whose stand-in for `bun test` `bun check` skips; [Render pages on the server with hono/jsx](009-render-pages-on-the-server-with-hono-jsx.md), why the `react` plugin doesn't fit.
- Details: [development.md](../development.md), [ARCHITECTURE.md](../../ARCHITECTURE.md#dependency-rules), and the comments in `bunfig.toml`.
