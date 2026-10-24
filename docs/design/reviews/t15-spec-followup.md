Spec follow-up: **original P2 resolved; zero new findings in the exact delta**.

Verified the actual checkout `/Users/christian/.codex/worktrees/t15-upstream-oauth/patchbay` is clean at HEAD `c1f4b070d250ee56452c0838b7bbcbf686924788`. Reviewed the nonempty `3ae23a46578b4f89d002a3b1d8371cc696a8a48b...HEAD` diff and both commits. Live #24/#1 bodies/comments still match the original review inputs; both remain OPEN. The committed original Spec report matches its preserved original byte-for-byte.

[consumer-tools.ts:168](/Users/christian/.codex/worktrees/t15-upstream-oauth/patchbay/packages/services/src/consumer-tools.ts:168) now predicates rejection persistence on Connection ID, credential generation **and credential revision**. [connections.ts:432](/Users/christian/.codex/worktrees/t15-upstream-oauth/patchbay/packages/services/src/connections.ts:432) checks the snapshot revision before either credential rejection or tool-availability updates. Late old-token failures therefore cannot disable the committed replacement. This satisfies D5 [line 84](/Users/christian/.codex/worktrees/t15-upstream-oauth/patchbay/docs/design/upstream-profiles-contract.md:84): “Auth rejection marks that credential unusable/reconnect-required”.

The cookie refactor preserves attempt-specific names, HttpOnly/SameSite=Lax, Secure on HTTPS, no Domain, duplicate-proof rejection, and service-owned digest/session/generation/Connection binding. Form-error ownership and shared mutation lifecycle changes introduce no observed Spec regression or unasked scope.

Inspected the supplied genuine RED logs (both races expected 200, received 503), GREEN 2/2 in 16.1s, and combined callback/browser/native-handoff/race GREEN 6/6 in 37.7s. The cases exercise one refresh, another independent grant, and restart without replay through public interfaces.

This remained read-only: no builds, tests, installation, or application sessions were run by this reviewer. The complete final root test/cache gate remains pending; real-provider/account acceptance remains separate.
