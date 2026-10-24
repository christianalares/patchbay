## Standards follow-up

Actual shell tools confirmed cwd `/Users/christian/.codex/worktrees/t11-activity/patchbay`, clean status, HEAD `2d9848ebf4f4a249fa06d5b0139ab1714be51cee`, and resolving prior checkpoint `39c0ac57ae256b2812d0f35930ef6a0e5f21215b`. Reviewed the complete six-file three-dot delta and surrounding committed source. No tests, builds, installs, mutations, or delegation performed.

**Original P2 resolved.** [packages/services/src/index.ts:153](/Users/christian/.codex/worktrees/t11-activity/patchbay/packages/services/src/index.ts:153) now constructs the complete `installationServices` object before setting `opened = true` and returning it. If eager Activity pruning throws, `opened` remains false and the existing `finally` closes SQLite and releases the installation lock. This satisfies the resource-release requirement in [installation-contract.md:29](/Users/christian/.codex/worktrees/t11-activity/patchbay/docs/design/installation-contract.md:29).

**New delta findings:** None. The metadata guard reuses the shared permission check and error-first convention. The added test exercises public history responses, denied provider effects, and direct rediscovery. Documentation preserves the original reports and clearly distinguishes source review, focused checks, and the pending full suite.

**Possible baseline smells:** None actionable across all twelve heuristics, applying repository overrides and tooling exclusions.

**Remaining Standards findings: 0 documented-standard breaches; 0 possible-smell findings.**
