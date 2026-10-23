No unresolved or new Spec findings in `ce404797a5dfd6de0aa135d39f4e3f59bcf35491`.

The original P2 is resolved. Discovery and invocation failures now share a generation-checked durable coordinator update ([consumer-tools.ts:127](/Users/christian/.codex/worktrees/t7-tool-dispatch/patchbay/packages/services/src/consumer-tools.ts:127)), satisfying D5’s requirement that “Auth rejection marks that credential unusable/reconnect-required.” The new public 401/403 regressions cover subsequent search/describe/call rejection with zero upstream traffic, then Owner credential replacement and recovery through fresh describe.

The shared SDK configuration preserves fixed credentials, disabled automatic recovery/retry, bounded worker validation and per-invocation dispatch binding. The depth-scan extraction preserves explicit bounds. No scope expansion found; #20 retains Activity views and retention acceptance.

Actual-tool audit verified the exact cwd, clean detached HEAD, refs, one fix commit and nonempty 20-file delta from `0e628e812648a6c6271056c675d7c7ffd4c3e135`. Reviewed actual changed code/tests, relevant installed SDK behavior, D4/D5 obligations and live #16; native #15/#5 remain closed. No edits, tests, builds, installations or tracker mutations performed. The independently running full suite remains pending.
