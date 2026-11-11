The bounded correction is sound. [restore-domain.ts:236](/Users/christian/.codex/worktrees/t23-restore/patchbay/packages/services/src/restore-domain.ts:236) now recognizes `tool-call`, matching the durable writer at [tool-execution.ts:99](/Users/christian/.codex/worktrees/t23-restore/patchbay/packages/services/src/tool-execution.ts:99). It preserves the strict allowlist, record validation, stored counters and original timestamps.

This satisfies D7’s requirement to “Retain counters/expiry without restarting retry windows.” The recorded public GREEN reaches the previously blocked recovery, re-export and repeated-restore assertions. All three original Spec findings remain resolved; no new material finding in this delta.

The supplied 1,222 ms reproduction with no kill rules out my earlier cancellation hypothesis for that failure.

Read-only source/log review; no jobs or edits performed. The new complete gate remains pending.
