# Patchbay coding standards decisions

The owner agreed on the standards below on 2026-11-27. The [October interview](code-conventions-interview.md) records the earlier decisions, and the [code style guide](../agents/code-style.md) describes the current rules.

## Patchbay baseline

- `pnpm lint` passed. Its root Biome pass checked 599 files and reported two informational template-literal suggestions in CLI tests. Five package lint tasks also passed using cached results.
- `pnpm typecheck` passed with all nine Turbo task results cached. A separate server compiler run with the four proposed checks for unused locals, unused parameters, switch fallthrough and unchecked side-effect imports passed.
- A read-only formatter trial used Biome 2.6.2 with two spaces, 100 columns, single JS/TS quotes and semicolons as needed. It flagged 576 of 599 files. The formatter trial did not rewrite files.
- A source syntax spot check found multiline expression-body arrows and nested awaits in existing application code and tests. Moving an await can affect argument order, short-circuiting or concurrency, so these candidates require context.
- Installed TanStack Query core 5.104.5 has `query()`. It can await stale data and apply `select` to its result while the raw value remains cached. Review each older call's intent and test authorization, caching and route recovery before replacing it.

## Accepted in round 1

The owner accepted all seven recommendations on 2026-11-27.

1. Adopt two spaces, a 100-column target, single JS and TS quotes, and semicolons as needed. Retain Biome and the existing generated-file exclusions.
2. Keep braced control flow, intentional blank lines and explicit returns for multiline arrows. Name awaited results before parsing, validating or transforming them. Direct returns can forward a result. Enforce braces mechanically and review the other readability rules in context.
3. Apply the decisions across existing authored code. Isolate mechanical formatting and preserve evaluation order, concurrency, error handling and framework control flow during the readability pass.
4. Keep the existing recommended Biome rules and extend the Lucide restriction to subpaths. Enable the four additional TypeScript checks for unused locals, unused parameters, switch fallthrough, and unchecked side-effect imports after verifying them across the workspace. A read-only `tsc --noEmit` run with all four flags passed in each of the seven application, runtime, test and library configurations.
5. Make `pnpm format` formatting-only. Keep scoped package checks and give the root quality command one combined Biome pass plus typecheck. PR CI remains a separate decision.
6. Keep Patchbay's dashboard registries, derived types, validators and success-only form effects. Query freshness, form-validation timing and route-shell or retry changes are separate behavior work with browser coverage.
7. Keep the shared-service architecture and portable configuration. Defer a lab structure, a locale package, and a custom workspace checker. Add mechanical checks for specific gaps as they arise.

## Accepted in round 2

The owner chose to run `pnpm quality` on every pull request. The workflow uses Ubuntu, the pinned Node and pnpm versions, and a frozen lockfile. On a cold run the typecheck graph can build dependencies, including shared declarations and the server bundle for CLI test types. Distribution and integration checks use their existing entry points. [Quality workflow](../../.github/workflows/quality.yml), [code style](../agents/code-style.md#enforcement).

## Applied and verified

- Commit `2467f26` contains the formatter configuration and its mechanical pass. Syntax and rendered JSX text comparisons passed for all 575 reformatted source files.
- The readability pass added explicit multiline arrow returns and blank lines around standalone guards and final returns or throws. Syntax comparisons passed after accounting for the arrow block shape. The subsequent named-await and template-literal edits were reviewed at their call sites.
- `pnpm format:check`, `pnpm lint`, and `pnpm quality` passed. The PR job's frozen install and quality command passed in a fresh Linux container with pinned Node and pnpm. A lint probe confirmed that application code rejects both direct and nested Lucide imports while the registry and UI primitives retain their exceptions.
- All six `pnpm test:smoke` scenarios passed. Twelve selected installation tests also passed, covering collaborative restore, Slack handoff, Bot authority and token management, Connection setup, CLI shortcut reconciliation, upstream OAuth, and consumer protocol and storage behavior.
