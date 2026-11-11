Documented standards: **1 finding**.

- **[P3] Register the guidance validator.** [apps/server/src/server-fns/catalog.ts:15](/Users/christian/.codex/worktrees/t19-notion/patchbay/apps/server/src/server-fns/catalog.ts:15) adds `catalog.guidance`, but `inputValidators.catalog` in `server-fns/index.ts` has no matching `guidance` entry. [docs/agents/data-access.md:15](/Users/christian/.codex/worktrees/t19-notion/patchbay/docs/agents/data-access.md:15) requires browser-safe validator registrations “using matching domain/operation names.” Export `catalogGuidanceSchema` through that registry so the new operation follows the prescribed validation boundary.

Heuristic smells: **0 findings** across all 12 baseline categories. Repository-required thin adapters and registries were respected.

Inspected every changed text hunk, surrounding catalog/OAuth/registry code, relevant standards/contracts/ADRs, and four committed screenshots. Checkout remained clean at `8d98a69cdba28a348fea86ff04af701e602f4b81`. No tests, builds, runtime processes, tracker actions, or edits were performed.
