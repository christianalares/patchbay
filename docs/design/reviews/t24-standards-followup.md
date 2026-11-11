Reviewed delta `d97c75d...18dc013` while retaining the full baseline review and all twelve Fowler heuristics.

**Original concerns**

All five documented-rule groups are cleared:

- Host probes distinguish confirmed absence from observation failure; non-ESRCH process errors fail closed.
- Awaited results are named before consumption.
- Multiline arrows use explicit blocks and returns.
- Test failure handling uses error-first `tryCatch` and validated error properties.
- Lifecycle and command phases have logical spacing.

The original **Mysterious Name** judgment is also cleared: `processRunning` now describes the successful process observation explicitly.

The shell guard, Node adapter and private readiness IPC preserve the required native boundary and use the same foreground server. No additional hard violation found.

**New judgment call — 1**

- **P3, possible Duplicated Code:** `apps/cli/tests/service.spec.ts:48–54` and `958–963` independently parse the same launchctl table using `.split("\n")`, `.map((line) => line.trim().split(/\s+/))`, then label lookup. Extract a test-local job-row helper returning PID and exit status; both observations can consume it without sharing production internals.

Recorded focused passes do not establish either earlier installation failure’s cause. Full-suite/cache, Intel execution and H5 acceptance remain pending.

End HEAD is `18dc01375103a4be33918a1567159392d00cf2f2`, status clean, and all **601/601** manifest hashes match. No runtime checks performed.

**Standards count: 0 hard violations, 1 judgment. Worst remaining concern: duplicated test observation parsing.**
