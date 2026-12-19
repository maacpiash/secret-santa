---
title: Organise code in flat feature folders
parent: Decisions
nav_order: 8
status: accepted
date: 2026-12-19
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Organise code in flat feature folders

## Context and Problem Statement

The app has a handful of features (auth, parties, membership, invites, draw, platform) and code they share: types, database access, email, page layout. How should the code be laid out so a feature's code stays together, layer rules still hold, and features don't tangle?

## Decision Drivers

- Working on a feature should mean working in one folder.
- Layer rules (what may import what) should still be clear.
- Features must not depend on each other.
- Tests must be able to replace the mailer, the clock and token generation.

## Considered Options

- Layers first (`domain/`, `application/`, `infrastructure/`, `presentation/`), each holding every feature
- Feature folders with layer subfolders inside each
- Plain vertical slices with a `shared/` folder
- Flat feature folders whose files' layer comes from their name, with shared technical code in top-level `domain/`, `infrastructure/` and `presentation/`

## Decision Outcome

Chosen option: "flat feature folders, with shared code in top-level layer folders", because it keeps each feature's code together while keeping the layer rules: a file's role comes from its name.

- **Features never import from each other**; only `src/index.tsx` wires them in (AGENTS.md hard rule 1). They share URLs, not imports.
- **Use cases use Drizzle directly**, with no repositories; the mailer, clock and token generation are behind interfaces, because tests replace them.
- **A top-level `application/` folder** holds use-case helpers several features share (the first: `requirePartyRole`), because they query the database, so they aren't pure enough for `domain/`.

### Consequences

- Good, because a feature is one folder, and its files say what they are.
- Good, because features stay independent, so one can change without touching another.
- Bad, because shared logic has to move out of a feature into a top-level folder before a second feature can use it (for example, invite expiry moved to `domain/` for organiser invites).
- Bad, because without repositories, use cases are tied to Drizzle.

### Confirmation

`bun run lint` checks hard rule 1 in [AGENTS.md](../../AGENTS.md) and the layer rules in [ARCHITECTURE.md](../../ARCHITECTURE.md), with `import/no-restricted-paths` zones in `bunfig.toml` ([Type-check and lint with Bun](029-type-check-and-lint-with-bun.md)). Test files are exempt. Inside a feature the layer is decided by file names, which the zones can't see, so code review still checks that a use case doesn't import `hono` or `presentation/`.

## Pros and Cons of the Options

### Layers first

- Good, because the layers are obvious.
- Bad, because every feature is spread across three or four folders.

### Layer subfolders inside each feature

- Good, because both the feature and the layer are visible in the path.
- Bad, because each subfolder held only one to three files.

### Vertical slices with `shared/`

- Good, because it's simple.
- Bad, because `shared/` has no layer rules, so it tends to collect everything.

### Repositories for every table

- Bad, because with one database and plain SQL, they'd mostly pass calls through.

## More Information

- 8 December 2026: the layout and Drizzle without repositories were decided when the project was set up (`dd67e2c`, former decisions 15 and 16). The `application/` folder came the same day with parties and share links (`1fe898c`, former decision 22).
- In the same session, other layouts were raised and set aside for later: making features part of the application layer, dissolving `application/` into `features/auth/` (which would break hard rule 1), and merging `domain/` and `application/` into `core/`.
- 19 December 2026: the layer rules and hard rule 1 became lint rules (`95f1cf0`), instead of the `dependency-cruiser` rules on the roadmap. See [Type-check and lint with Bun](029-type-check-and-lint-with-bun.md).
- Details: [ARCHITECTURE.md](../../ARCHITECTURE.md), [conventions.md](../../.agents/docs/conventions.md).
