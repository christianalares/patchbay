Standards follow-up: **zero unresolved or new findings in the reviewed fix delta**.

All original findings are addressed:

- Discovery and invocation authentication rejection share a coordinated, credential-generation-checked persistence helper. New public 401/403 regressions assert blocked subsequent traffic and recovery after Owner replacement.
- CLI/Hono mutations and test enrollment results use named awaited intermediates.
- Reported multiline arrow expressions now use explicit blocks and returns.
- Both duplication judgments are resolved: one JSON-depth helper receives explicit 32/40 limits after byte bounding; one upstream-client factory owns pinned negotiation, scoped credentials and no-retry transport configuration.

The additional changes capture the expected invocation name/serialized arguments before asynchronous preparation and preserve the outcome correlation ID in the returned error. No actionable new documented-standard breach or Fowler heuristic identified.

Actual-tool audit verified the exact checkout `/Users/christian/.codex/worktrees/t7-tool-dispatch/patchbay`, clean status before/after, both refs resolving and HEAD remaining `ce404797a5dfd6de0aa135d39f4e3f59bcf35491`. Inspected the nonempty 20-file comparison:

`git diff 0e628e812648a6c6271056c675d7c7ffd4c3e135...ce404797a5dfd6de0aa135d39f4e3f59bcf35491`

Its sole commit is `ce40479 fix(mcp): retain discovery credential rejection and address review (#16)`. Reviewed actual changed code/tests, shared helpers and surrounding dispatch/error/byte-limit seams against the previously established repository standards and all twelve smell heuristics.

No edits, installs, builds, tests or tracker mutations performed. Full-suite verification remains pending; this source review does not establish its result.
