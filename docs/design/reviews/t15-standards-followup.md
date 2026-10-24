Reviewed exact delta `3ae23a46578b4f89d002a3b1d8371cc696a8a48b...HEAD` at clean, unchanged HEAD `c1f4b070d250ee56452c0838b7bbcbf686924788` (commits `0b464d1`, `c1f4b07`). Verified checkout, revisions, nonempty source diff and necessary surrounding code with actual tools. Original standards/contracts, tooling exclusions and all twelve labelled smell heuristics remain applicable.

All original obligations are resolved:

- **Meaningful verification:** `upstream-oauth.spec.ts:1550–1554` now awaits the named `resolutions` read inside each DNS poll iteration. All other current poll callbacks read live state.
- **Service/transport separation:** `upstream-oauth-adapter.ts:69–70,115–130` owns Cookie parsing and Set-Cookie serialization. The service receives an attempt-ID→proofs map, enforces exactly one proof and its digest, and returns a neutral flow proof. Browser/session/generation/revision checks remain service-owned; the HTTP response exposes only the receipt.
- **Form ownership:** `upstream-oauth-manager.tsx:178` passes the configure error into its dedicated form and excludes it from container errors.
- **Explicit multiline returns:** `mutations/connections.ts:132–137` now uses an explicit block and return.
- **Possible Duplicated Code judgement:** both mutation domains now reuse the focused `connection-lifecycle.ts` defaults; the duplicated invalidation lifecycle is removed.

Inspected the added held-rejection HTTP fixture and both public race cases. Rejection persistence now checks the rejected credential revision; stale probe errors also preserve newer tool availability. The tests observe a held old-token request, one committed rotation, safe late rejection, another usable grant, and restart continuity without extra refresh. No delta standards violations, new smell findings or regressions identified.

Inspected existing logs: DNS RED→GREEN 1/1; race RED→GREEN 2/2; combined fixes 6/6; typecheck 9/9 (8 cached); lint 5/5 (4 cached). I ran no tests/builds/runtime jobs. Final root `pnpm test` remains pending.

Saved my original report verbatim to `/tmp/patchbay-t15-standards-original-exact.md`. Byte comparison with `docs/design/reviews/t15-standards-original.md` passed, including quote escaping; no transcription correction is needed.
