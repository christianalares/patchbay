Read-only audit verified `/Users/christian/.codex/worktrees/t7-tool-dispatch/patchbay`, clean status before/after, both refs resolving, and HEAD pinned at `0e628e812648a6c6271056c675d7c7ffd4c3e135`. Reviewed nonempty `git diff 70d8f3a6e79b878e68658d16cf569251de80b5e6...0e628e812648a6c6271056c675d7c7ffd4c3e135`, containing one commit: `0e628e8 feat(mcp): discover and invoke permitted Connection tools (#16)`. Inspected changed source, tests, migrations, guides and relevant contracts. No additional CONTRIBUTING/CODING_STANDARDS source found. No edits, installs, builds, tests or tracker mutations.

Documented-standard breaches:

- **Rejected discovery credentials remain reusable.** `packages/services/src/consumer-tools.ts:162–168` lets discovery authentication failure escape without updating credential status. Its durable rejection handling at `426–444` only surrounds invocation, after refresh already completed. Thus a search/describe/call receiving discovery 401/403 can retry the same credential and later succeed without replacement. `docs/design/upstream-profiles-contract.md:84` requires: “Auth rejection marks that credential unusable/reconnect-required.” Apply the generation-checked coordinated status update to discovery failures too.

- **Nested awaited transformations.** `apps/cli/src/connection-command.ts:124,138` and `apps/server/runtime/start.ts:274,289,313` embed awaited Connection mutations inside JSON serialization/responses. New tests similarly use `credentials.push(await …enroll…)` at `apps/cli/tests/tool-dispatch.spec.ts:1158,1208`. Name results first, per `docs/agents/code-style.md:7`.

- **Multiline arrow returns lack blocks.** Contrary to `docs/agents/code-style.md:8`, examples occur in `packages/services/src/consumer-tools.ts:234–249,382–425,485–496`; `tool-execution.ts:106–112,133–141,146–158`; `tool-invocation.ts:24–28`; `tool-result.ts:63–70`; `upstream-target.ts:132–160`; and `apps/cli/tests/tool-dispatch.spec.ts:233–240,442–446`, plus repeated multiline polling/timer callbacks. Use explicit blocks and returns.

Fowler judgments, not hard violations:

- **Possible Duplicated Code:** `consumer-resource.ts:376–400` repeats `upstream-response.ts:162–185`: `"let depth = 0"`, `"let quoted = false"`, `"let escaped = false"` and the same lexical scanner. Extract a byte-bounded JSON-depth helper with an explicit limit.
- **Possible Duplicated Code:** new `tool-invocation.ts:40–133` repeats `remote-mcp.ts:17–92` client negotiation, credential headers and no-retry transport configuration. A focused shared upstream-client constructor would reduce security-setting drift.
