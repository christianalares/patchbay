## Standards

Shell verification confirmed `/Users/christian/.codex/worktrees/t11-activity/patchbay` is clean, HEAD is `39c0ac57ae256b2812d0f35930ef6a0e5f21215b`, and baseline `d35c81c16491c45ae89477b71b142a8404857b64` resolves. Reviewed the actual committed three-dot diff and relevant source/rules. No tests, builds, installs, or mutations performed.

**Documented-standard breach — P2:** [packages/services/src/index.ts:156](/Users/christian/.codex/worktrees/t11-activity/patchbay/packages/services/src/index.ts:156) constructs Activity after `opened = true`. Its new constructor immediately calls `pruneActivity(db)` ([activity.ts:32](/Users/christian/.codex/worktrees/t11-activity/patchbay/packages/services/src/activity.ts:32)), which executes a database DELETE. If that throws during startup, `openInstallation` rejects without returning its `close()` function, while its `finally` skips closing SQLite and releasing the installation lock because `opened` is already true. Resources remain held until process exit.

This breaches [installation-contract.md:29](/Users/christian/.codex/worktrees/t11-activity/patchbay/docs/design/installation-contract.md:29): “Failed startup leaves recoverable durable state and releases resources.” Construct the installation and complete eager initialization before setting `opened = true`, then transfer ownership to the caller.

**Possible baseline smells:** None actionable after considering all twelve heuristics and suppressing repository-required thin adapters and registry wrappers.

**Remaining findings: 1 documented-standard breach; 0 possible-smell findings.**
