**All four original Spec findings are resolved: 2 P1 and 2 P2. New findings: 0. Outstanding: 0.**

Verified the actual checkout remains clean at `32c46378d715091d69b0cbd9591f458d3c23670a`, with the expected two commits and nonempty exact delta. Refetched live #1/#26 and native blockers; #13/#7 remain closed. The original report is preserved verbatim.

1. **Replay-history race resolved.** [catalog.ts:955](/Users/christian/.codex/worktrees/t17-provider-catalog/patchbay/packages/services/src/catalog.ts:955) merges the reviewed source into current histories after conflict checks, preserving another origin’s concurrent acceptance. The strengthened regression requires both operations to succeed in refresh-then-selection order, preserves revision 2/sequence 42, and rejects replayed 41. Earlier precondition failures are correctly excluded from floor-loss evidence.

2. **Startup availability resolved.** [catalog.ts:573](/Users/christian/.codex/worktrees/t17-provider-catalog/patchbay/packages/services/src/catalog.ts:573) handles seed-job and individual seed-validation failures recoverably. The external shortened-timeout regression demonstrates readiness and preservation of the applied Connection snapshot. It is correctly described as timer-fault evidence, not a measured real-time capacity limit.

3. **Quarantine reconsideration resolved.** [catalog.ts:537](/Users/christian/.codex/worktrees/t17-provider-catalog/patchbay/packages/services/src/catalog.ts:537) revalidates retained non-withdrawn raw definitions even when their validated definition is null. The regression recovers compatibility on ordinary restart without changing revision, digest, raw bytes or applied snapshot.

4. **OAuth compatibility resolved.** Catalog ingestion and D5 setup validation now share [supportsOAuthSetupValues](/Users/christian/.codex/worktrees/t17-provider-catalog/patchbay/packages/contracts/src/upstream-oauth.ts:56), rejecting reserved parameters and unsupported scope values. Public tests cover signed quarantine, valid siblings and local rejection.

The shared worker change waits for termination and slot release before completing, retaining the global two-worker, 64 MiB, one-second/no-queue boundary. No new Spec issue or scope creep was found while retaining all original D4–D8 obligations.

Inspected records show 27/27 focused cases and successful typecheck/lint/build. I ran no jobs or mutations. The complete root runtime/build-cache gate remains pending.
