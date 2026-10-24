Reviewed the full diff at `d97c75d`; all 598 manifest hashes match and HEAD/status remain unchanged. All twelve Fowler heuristics assessed. No runtime checks performed.

**Hard violations — 5 groups**

- **P2: Failed host probes become confirmed absence.** In `apps/cli/src/macos-service-manager.ts:106–109`, `succeeds()` converts every launchctl failure—including timeout or execution failure—to `false`. `job():215–218` then reports unloaded; `stop():363–365` can succeed and uninstall can remove files without confirming absence. Violates `docs/agents/data-access.md` (“Do not use it to swallow errors”) and `architecture.md` (“Never report a successful … lifecycle operation that did not happen”). Distinguish confirmed missing jobs from observation failures and fail safely for the latter.
- **P3: Unnamed awaited intermediates.** Violates `docs/agents/code-style.md`’s named-results rule. Manager locations: 179–182,204,381,431,494,496. Test locations: 58,87,117,121–133,140,175–176,210,218,324,358,485–486,545–546,576,579,730–731. These nest awaits in comparisons, parsing, assertions, or returns; assign results first.
- **P3: Implicit multiline arrow returns.** Same guide requires explicit blocks/returns. Locations: manager124,327,330,403; `service-command.ts:10`; `service.spec.ts:217,344,521,553`.
- **P3: Routine failure handling bypasses the shared convention.** `service.spec.ts:26–44,304–308,526–531,771–774` use native catches/promise rejection handlers for ordinary recovery/translation. Use error-first `tryCatch` under `docs/agents/data-access.md`. The asserted failure shape at34 and typed rejection parameters also bypass the validation-before-narrowing rule in `code-style.md`; validate captured error properties.
- **P3: Logical phases lack separation.** `service-command.ts:8–87` and manager428–542 run validation, configuration, publication and dispatch/output phases together without internal blank lines. Apply `code-style.md`’s logical-step separation rule.

**Judgment call — 1**

- **Possible Mysterious Name**, manager378–381: `const [alive] …; if (alive && …)`. `alive` contains an error, becoming truthy when the process probe fails. Rename it `processError` and express the exit observation explicitly.

**Count: 5 documented-standard groups, 1 heuristic. Worst Standards concern: host observation failures can produce successful lifecycle receipts.**
