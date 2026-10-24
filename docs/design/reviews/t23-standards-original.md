**Documented-standard violations**

- **[P2] Associate confirmation errors with the checkbox.** `apps/server/src/components/forms/recovery-review-form.tsx:128–139` renders validation errors without `aria-invalid`, an error ID, or `aria-describedby` on the checkbox. Submitting an unchecked confirmation produces an error that assistive technology cannot associate with its control. `docs/agents/dashboard.md`, “Forms,” requires controls to be associated with their errors and invalid state.

- **[P3] Derive existing payload types.** `apps/server/src/components/recovery/recovery-review.tsx:1,18,77,191,280` types query-backed props directly through `RestoreReport` instead of `QueryOutput["backup"]["status"]["repairs"]`. `packages/services/src/restore-credentials.ts:188–194` separately copies the existing `OAuthSecretBinding` shape. `docs/agents/data-access.md`, “Derived types,” requires registry-derived consumer types; `docs/agents/code-style.md`, “TypeScript,” requires deriving existing contract shapes.

- **[P3] Name awaited intermediate values.** Examples include `apps/cli/src/backup-command.ts:291` (`await readJsonInput()` inside `client.request`), `apps/cli/tests/restore-ui.spec.ts:63,85`, `restore-migration.spec.ts:49–51,72`, and repeated nested assertions/transformations throughout `restore.spec.ts` and `restore-faults.spec.ts`—including `Number(await readFile(...))` at the latter’s line 464. `docs/agents/code-style.md`, “Readability,” explicitly requires named awaited results before parsing or transformation.

- **[P3] Add blocks to multiline arrow returns.** Production occurrences: `restore-credentials.ts:235,238`, `restore-validation.ts:329,354`, `restore-domain.ts:421`, `restore.ts:393`, contracts `restore.ts:41`, `recovery-review-form.tsx:67`, and `recovery-review.tsx:167`. Equivalent occurrences appear in the new migration, faults, and restore tests. `docs/agents/code-style.md`, “Readability,” requires explicit blocks and returns for multiline expressions.

**Judgment call**

- **Possible Duplicated Code:** `packages/services/src/restore-credentials.ts:197–213` repeats the upstream OAuth key derivation and binding sequence from `upstream-oauth-secret.ts:18–32`: `"patchbay-upstream-oauth-v1", installationId, purpose, binding.connectionId, ...`. Share the key/AAD construction while retaining restore’s stricter decoding, so credential-format changes cannot leave ordinary operation and restoration using different bindings.

Reviewed the committed source, tests, migrations, configuration, and delivery changes. No tests or builds were run.
