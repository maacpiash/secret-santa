---
title: Validate input with hand-written parsers
parent: Decisions
nav_order: 21
status: accepted
date: 2026-12-10
decision-makers: Ahad Chowdhury
consulted: Claude Code
---

# Validate input with hand-written parsers

## Context and Problem Statement

Every form posts text that ends up in the database, in pages and in emails. A security audit on 10 December 2026 asked whether input was validated well enough, and whether a schema library should do it. How should the app validate what forms send?

## Decision Drivers

- Few dependencies, each one a supply-chain risk to vet and keep updated.
- Errors shaped for the form, shown next to the field.
- The same rules for the same kind of text everywhere.
- Oversized requests refused before any parsing.

## Considered Options

- zod or valibot schemas for every route
- A hand-written, tested parser per form, sharing free-text rules through `domain/text.ts`

## Decision Outcome

Chosen option: "a hand-written parser per form", because there are nine small forms, each already parsed by a tested function that returns form-shaped errors, and a schema library would mean another dependency to vet and update for the same checks. Every request also has a 64 KB body limit.

The audit found gaps in *what* was checked, not in *how*: Google names, party names and email characters. Those were fixed in the parsers, and free text now goes through the shared rules in `domain/text.ts`.

### Consequences

- Good, because there's no extra dependency.
- Good, because each parser returns exactly the errors its form shows.
- Bad, because each new form needs its own parser and tests.
- Bad, because rules can drift unless free text goes through `domain/text.ts`.

### Confirmation

`domain/text.test.ts`, the parser tests in each feature, `presentation/body-limit.test.ts`; [conventions.md](../../.agents/docs/conventions.md) asks for a parser per form.

## Pros and Cons of the Options

### zod or valibot

- Good, because schemas are declarative and well known.
- Bad, because it's another dependency, and its errors still have to be mapped to each form.

## More Information

- Decided on 10 December 2026 after the security audit (`4cf7fd6`, former decision 42), from the checklist's "must" items.
