Reviewed clean HEAD `504e3d8` against `eed058e`; the diff is nonempty.

Documented violations:

- **P3 — Handled failures bypass the shared convention.** `apps/cli/tests/docker.spec.ts:347–350,375–378` converts rejections through `.then`; lines 386–390 recover through native `catch`, and line 508 suppresses rejection through `.catch`. `scripts/verify-docker-image.mjs:124–130` also translates an ordinary failure through native `catch`. `docs/agents/data-access.md:45` and `code-style.md:12` require error-first `tryCatch` for handled failures. Preserve necessary finalization separately. The blanket cleanup catches at test lines 563–569 should distinguish expected absent resources from unexpected cleanup failures.

- **P3 — Awaited values lack named intermediates.** `docker.spec.ts:380,409–419,445,486,522–524,545,554` nests awaited results inside assertions or serialized objects; line 387 returns an awaited value directly. For example, `"expect(await status()).toEqual(original)"` and `"upstream: await evidence()"` conflict with `docs/agents/code-style.md:7`. Assign results before consuming them.

- **P3 — Logical phases lack spacing.** The Docker test’s setup, bootstrap, enrollment, restart/replacement, custody inspection and shutdown phases run together without blank lines (`docker.spec.ts:109–557`). The receipt driver similarly joins source capture, image inspection, native execution and journey execution. `docs/agents/code-style.md:6` requires blank lines between logical steps. Separate those phases while keeping related statements together.

Heuristic judgment:

- **Possible Duplicated Code, P3.** `docker.spec.ts:222–231,396–406,535–544` repeats the Compose startup/wait sequence, including `"--detach", "--no-build", "--pull", "never"` and `"--wait", "--wait-timeout", "60"`. Extract a local startup helper with the concrete force-recreation variation.

No additional actionable findings from the twelve supplied smell heuristics. No tests, builds or runtime commands were run; the final whole gate remains pending.
