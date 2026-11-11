## Standards

**Documented violations**

- **P3 — Multiline arrow returns lack explicit blocks.** [migrations.ts:33](/Users/christian/.codex/worktrees/t22-backup/patchbay/packages/services/src/migrations.ts:33) adds `.map((migration) => ({ … }))`; [tool-execution.ts:153](/Users/christian/.codex/worktrees/t22-backup/patchbay/packages/services/src/tool-execution.ts:153) and [consumer-tools.ts:647](/Users/christian/.codex/worktrees/t22-backup/patchbay/packages/services/src/consumer-tools.ts:647) similarly return multiline calls implicitly. New test callbacks include `backup.spec.ts:18` and `backup-resource.ts:49`. `docs/agents/code-style.md:8` explicitly requires blocks and `return` for multiline arrow expressions. These require manual correction; the configured braced-control-flow rule does not enforce this convention.

- **P3 — Awaited intermediates are transformed inline.** [backup.ts:307](/Users/christian/.codex/worktrees/t22-backup/patchbay/packages/services/src/backup.ts:307), lines 308, 332 and 399 use expressions such as `(await stat(path)).size`. The new resource fixture repeats this at `backup-resource.ts:62–75`, and the suite includes `Buffer.from(await result.arrayBuffer())` at `backup.spec.ts:171` plus repeated property extraction from awaited responses. `docs/agents/code-style.md:7` requires naming awaited intermediate results before transformation. Assign the result first, then read or transform it.

**Heuristic finding — judgement call**

- **P3 — Possible Duplicated Code.** [backup-command.ts:22](/Users/christian/.codex/worktrees/t22-backup/patchbay/apps/cli/src/backup-command.ts:22) and line 99 repeat the private-parent policy: `!parent.isDirectory()`, `parent.isSymbolicLink()`, ownership/mode checks and canonical `realpath` comparison. A small local parent-validation helper would keep future custody-policy changes consistent while preserving each caller’s error category.

No further documented violations or actionable baseline smells found in the reviewed changes.
