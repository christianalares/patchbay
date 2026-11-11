# Standards review — dashboard navigation #45

Baseline: `aab060064acc0e71f4b5811a6c06a099e0959a02`.
Command: `git diff aab060064acc0e71f4b5811a6c06a099e0959a02...HEAD`.
Independent Standards reviewer; report preserved separately from Spec.

## Original review — `ef87d33`

- **[P2] Pin provider-update drafts to their original revision.** In
  `catalog-update.tsx:118`, the mounted form retains dirty input, but submission
  uses `connectionRevision: connection.revision` from the latest query result.
  A background refetch after a concurrent edit therefore grants an older draft
  newer authority. This violates `docs/agents/dashboard.md`, Everyday workflows:
  “background success must not silently give a draft newer authority.” Capture
  the revision when opening the draft and retain it until explicit refresh or
  successful submission. Cover concurrent editing and background recovery with
  a public browser test.
- **[P3] Use explicit blocks for multiline arrow returns.**
  `catalog-update.tsx:224`, also lines 275 and 311, adds callbacks shaped as
  `() => navigate({ ... })` spanning several lines. `docs/agents/code-style.md`,
  Readability, requires explicit blocks and `return` statements for multiline
  arrow-function return expressions. These manual rules are not enforced by
  the configured Biome rules.
- **Heuristic — possible Duplicated Code.** `access-mode-form.tsx:65` and
  `access-group-grant-form.tsx:160` repeat the same access-mode radio rendering:
  `Object.entries(accessModeLabels).map(...)`, bordered `Field`, `RadioGroupItem`,
  and associated label. A small shared access-mode choices component would give
  this repeated presentation one owner.

Total: 2 documented-standard findings; 1 heuristic. Worst finding: stale
provider-update drafts adopting a newer revision.

## Follow-up — `5d2099a`

**Standards: CLEAR** for baseline `aab0600` through `5d2099a`.

Previous findings are resolved:

- Provider-update drafts retain their initial Connection and catalog snapshots,
  including the revision submitted for concurrency checks.
- The flagged multiline callbacks now use explicit blocks.
- `AccessModeChoices` owns the shared radio presentation.

The advertised MCP URL change keeps trusted installation configuration behind
the server boundary, preserves Owner authorization, and derives the dashboard's
query type from the registered server function. Request-scoped Owner origin
remains separate.

No remaining documented-standard violations or actionable smell findings found
in the reviewed delta. This was read-only review; full-suite, package, and
retained-installation verification remain pending.

## Final delta — `86c782d`

**Standards: CLEAR** through `86c782d`.

The final delta introduces no additional findings. The empty-discovery text,
saved-credential counts, and explicit no-authentication explanation follow the
dashboard's status and recovery rules. The consumer URL guidance stays in the
authoritative dashboard guide.

Turbo's explicit test environment passthrough preserves the controlled test seam
without enabling external-provider checks.

Previous findings remain resolved. Review only; no edits, builds, or tests
performed. Execution results are recorded separately in the
[delivery record](../dashboard-navigation-delivery.md).
