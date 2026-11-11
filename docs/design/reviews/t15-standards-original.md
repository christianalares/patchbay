Reviewed `8b7277d2f5b8c9e3d67fa61628393d82a416cf4b...HEAD` at pinned HEAD `3ae23a46578b4f89d002a3b1d8371cc696a8a48b` (`feat: maintain independent upstream OAuth Connections (#24)`). Verified clean checkout, resolved baseline, nonempty diff, and unchanged HEAD after inspection. Read the supplied standards/contracts and actual changed source. No additional `CODING_STANDARDS.md` or `CONTRIBUTING.md` exists. No tests or runtime jobs executed; final full-suite validation remains pending.

Documented-standard findings:

- **P2 — Stale DNS polling defeats security-boundary verification.** `apps/cli/tests/upstream-oauth.spec.ts:1549–1554` reads `"const fileContents18 = await readFile(counter, \"utf8\")"` before polling; the callback repeatedly returns `"Number(fileContents18)"`. It cannot observe subsequent progress to four DNS resolutions. This conflicts with `AGENTS.md`’s meaningful behavior/security verification requirement and `docs/agents/workflow.md`’s verified-behavior requirement. Move the named awaited read inside the callback. The other two new polls read live state correctly.

- **P2 — HTTP cookie responsibilities enter shared business logic.** `packages/services/src/upstream-oauth.ts:152–170,519` parses the incoming Cookie header and returns a serialized `"HttpOnly; SameSite=Lax; Path=/api/"` response cookie. `docs/agents/architecture.md`, “Shared services and thin adapters,” assigns protocol adaptation to transport adapters; ADR 0010 preserves that boundary. Parse/serialize cookies in the HTTP adapter, retaining attempt binding and digest validation in the service.

- **P3 — Form-level errors bypass their owning form.** `apps/server/src/components/connections/upstream-oauth-manager.tsx:179,195` passes `"error={undefined}"` while rendering configuration submission errors outside `UpstreamOAuthForm`. `docs/agents/dashboard.md`, “Forms,” requires forms to own form-level errors. Pass the configure error into the form; retain container-owned operation/query errors separately.

- **P3 — Multiline arrow lacks an explicit block.** `apps/server/src/mutations/connections.ts:149–154` uses `"connectionResult(() => serverFns.connections.configureOAuth(...))"` across multiple lines. `docs/agents/code-style.md`, “Readability,” requires an explicit block and return. Biome does not enforce this rule here.

Judgement heuristic:

- **Possible Duplicated Code:** `apps/server/src/mutations/upstream-oauth.ts:14–27` repeats `connections.ts:26–39`: `"invalidateQueries(queryOptions.connections.list())"` followed by inventory invalidation. Share this established Connection mutation lifecycle to prevent divergent cache behavior.
