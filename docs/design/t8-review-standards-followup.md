Standards follow-up: **all four original obligations resolved; no new documented-standard breach. One new heuristic finding.**

Actual shell checks verified the assigned checkout, clean status before/after, unchanged HEAD `1ec533aac5ccc2ef6042bd52b59d246dfb8a1da3`, and resolving original baseline `f4f5e7a9345d44ab276153a55e6757591e2d8f6c` and checkpoint `a4e278a07070215b486c65732e5125a0d728dbec`.

Reviewed the complete nonempty 20-file delta:

`git diff a4e278a07070215b486c65732e5125a0d728dbec...1ec533aac5ccc2ef6042bd52b59d246dfb8a1da3`

Its sole commit is `1ec533a fix(tool-policies): preserve reviewed grant and classification snapshots (#17)`.

Original obligations, preserved in `docs/design/t8-review-standards-original.md`:

- **Nested awaited transformations:** resolved. The public-test helper awaits a named response before inspecting status; response JSON also receives a named intermediate.
- **Multiline arrow expressions:** resolved across the reported service, dashboard and test hunks with explicit blocks/returns.
- **Swallowed cleanup failures:** resolved. `rm(hold, { force: true })` permits absent-file cleanup without suppressing unrelated filesystem failures.
- **Duplicated selection validity:** resolved. Owner inventory and consumer enforcement now share `hasCurrentSelection`.

The additional changes retain shared-contract validation and derived input types, use TanStack Form for complete submission snapshots, keep mutation effects in containers, and invalidate through registered query factories. Classification revision checking remains in the shared Owner service. Scalar reset counters do not duplicate ordinary form-field state.

New Fowler judgment, **not a hard violation**:

- **Possible Duplicated Code:** `apps/cli/tests/tool-policies.spec.ts:1427–1438,1488–1498,1552–1562,1642–1651` repeats the Owner login → Access Groups → inspector journey, including `"await page.goto(\`${installation.url}/login\`)"` and the same identifier/password/button locators. A small local browser setup helper could centralize that repeated navigation while retaining scenario-specific actions and assertions.

Applied the original standards inventory, all twelve smell heuristics, repository overrides and tooling exclusions. No edits, tests, builds, installs, ref changes or issue mutations performed. Runtime completion and Owner acceptance are not inferred.
