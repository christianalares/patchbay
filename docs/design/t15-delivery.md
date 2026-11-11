# T15 — Upstream OAuth delivery

Implements [#24](https://github.com/christianalares/patchbay/issues/24) against fixed baseline `8b7277d2f5b8c9e3d67fa61628393d82a416cf4b`. The implementation checkpoint is `3ae23a46578b4f89d002a3b1d8371cc696a8a48b`. This bounded slice adds one server-owned upstream OAuth lifecycle to both remote MCP and OpenAPI; provider-specific guided setup/catalog and real account/client/Owner acceptance retain their separate issues.

## Authority and source

The first actual probe verified `/bin/zsh`, the exclusive managed checkout `/Users/christian/.codex/worktrees/t15-upstream-oauth/patchbay`, clean exact baseline, Git, writable files and pnpm 12.6.0. The runtime had full filesystem/network access and approval never. No sandbox override was passed. Root owns integration, push, PR42, issue state, package/old-installation upgrade and archival. This worker made no tracker writes, pushes, primary-checkout changes, additional orchestrator or linked application sessions.

Read the full populated handoff, implement/TDD/code-review skills and workflow/tests/mocking references; AGENTS, glossary, applicable architecture/dashboard/data-access/code-style/workflow/tracker/domain guides; accepted interview outcomes; D1–D5 contracts and relevant ADRs; T4–T14 delivery evidence and integrated OpenAPI implementation. Fresh live #24 and parent #1 bodies/comments were read, and sole native blocker #13 was CLOSED. At checkpoint #24 and #1 remain OPEN; the parent had 17 comments. Those observations establish eligibility, not issue completion.

Frozen install passed (507 reused packages). Inspected the installed public `@modelcontextprotocol/client@2.3.1` root exports, types and implementation for `startAuthorization`, `registerClient`, `exchangeAuthorization`, `refreshAuthorization`, issuer checks and client-auth overrides. Checked the official [MCP authorization specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) and [Google web-server OAuth documentation](https://developers.google.com/identity/protocols/oauth2/web-server). No actual provider consent was attempted or claimed.

## Result and boundaries

Explicit setup validates exact issuer, S256 support, configured client authentication, metadata/resource/endpoints and each endpoint's independent network permission. MCP uses its exact protected resource; OpenAPI uses only its optional applied resource and supports explicit fixed endpoints without metadata. Dynamic registration runs only during explicit supported MCP setup. Endpoint DNS/TLS/redirect controls and response budgets reuse the existing target facade.

An Owner browser starts a ten-minute one-use flow with random state, S256 verifier and a separate attempt cookie; durable attempts bind Owner/session/generation, Connection/revision, app, issuer, resource, endpoints, scopes and stable callback. Cross-site GET renders an inert local landing page, scrubs its query first and posts protected same-origin JSON. Completion redeems once and stages credentials. Separate Owner confirmation acknowledges unverified identity before replacing working credentials. Cancelled, stale or failed attempts retain the prior grant.

AES-GCM ciphertext uses fresh nonces and installation/purpose/Connection/issuer/app/resource/generation binding. Saved client/token objects retain SDK fields and issuer stamps; scope evidence is separate when a refresh response omits scope. Access tokens only reach approved resource requests; app secrets only reach the approved token endpoint. Public status/readback excludes saved secrets. Generic account labels remain unverified, provider coupling is displayed, and broad grants do not enlarge Access Groups.

Refresh occurs after preliminary live policy, outside the coordinator, serialized per Connection/issuer/grant generation. A durable pending marker precedes one token request; rotated credentials commit before snapshot use and final native handoff checks credential revisions. Lost/invalid/uncommitted refresh requires reconnect without replay. Successful refresh omission preserves the old refresh token. Missing expiry permits use until rejection without a lifetime claim. Invocation never retries authentication, consent or tool dispatch. Local disconnect erases grant and saved app setup without claiming remote revocation.

Dashboard dedicated TanStack Form, registered mutations/queries/server functions and pushmodal integration cover setup, retained failed input, safe status, reconnect, staged confirmation, cancel and disconnect. CLI setup/status/cancel/disconnect use authenticated online management and protected stdin. CLI authorization provides a canonical dashboard handoff: a Management Credential cannot replace the initiating Owner browser session required by D5. Existing UI primitives were reused; no new primitive generation was necessary. Production requires HTTPS; explicit development allows only controlled loopback HTTP and separate endpoint approval.

## Public test evidence

All cases use the built running installation with temporary durable state, public management/browser/CLI/MCP interfaces and controlled issuer/resource fixtures. Fixture traffic and credential markers are observable evidence; tests do not inspect private database rows or mock application services. Clock/DNS/file-size faults are external process/OS harness controls, with no production test hooks.

Genuine sequential RED→GREEN verticals are retained in `/tmp/patchbay-t15-redN.log` and `/tmp/patchbay-t15-greenN.log`:

| N | Observed RED | Subsequent GREEN |
| --- | --- | --- |
| 1 | OAuth credential rejected 400 before implementation | Inert GET, staged grant, explicit apply/probe: 1/1, 5.2s |
| 2 | Expired grant did not refresh (0 token POSTs instead of 1) | Independent same-app grants/restart/concurrent rotation: 2/2, 14.3s |
| 3 | OpenAPI OAuth tool unavailable | Shared lifecycle and no invented resource: 1/1, 6.1s |
| 4 | Manage upstream OAuth UI absent | Browser reconnect/unverified confirmation/query scrub: 1/1, 6.6s |
| 5 | CLI command invalid | Protected setup/status/canonical browser handoff: 1/1, 6.6s |
| 6 | Direct apply accepted missing required scopes (200) | Rejected apply preserves old working grant: 1/1, 5.2s |
| 7 | Refresh silently accepted expanded scopes (200) | Reconnect and zero resource dispatch: 1/1, 5.0s |
| 8 | Fixed OpenAPI endpoints without metadata rejected (503) | Explicit S256 fixed setup: 1/1, 5.1s |
| 9 | Held refresh delayed shutdown 9,949ms | Abort within five-second grace; restart no replay: 1/1, 12.1s total |
| 11 | HTTP installation accepted despite no development flag | HTTPS/origin boundary: 1/1, 3.1s |
| 12 | Disconnect retained configured app credentials | Grant and app erasure: 1/1, 5.0s |

An early omission test title also mentioned missing expiry while only exercising refresh-token omission. The title was corrected and actual missing-expiry coverage was added before checkpoint; the original log is not reinterpreted as proof of an omitted expiry.

`red10.log` is honestly a first-pass supplemental success (duplicate wire Host, 1/1, 3.2s), despite its filename. It is not genuine RED evidence. Other supplemental logs under the same `/tmp/patchbay-t15-` prefix:

| Log | Actual result / behavior |
| --- | --- |
| `callback-matrix.log` | 1/1, 5.5s: swapped proofs/issuer/unknown or duplicate parameters/cross-site or simple/missing-Origin POST, one concurrent winner/replay, independent pending Connection |
| `refresh-cases.log` | 4/4, 28.3s: concurrent refresh, invalid/lost responses, omission, other-grant preservation |
| `endpoint-registration.log` | 4/4, 19.3s: exact none/basic/post methods, explicit DCR only at setup, separate endpoint permission, metadata redirect/issuer substitution |
| `persist-fault-control.log` | 1/1, 11.3s: bounded enlarged token commits and survives unrestricted restart; OS-limited independent rotation sends one POST, cannot commit, and requires reconnect with no replay after restart |
| `native-gate.log` | 5/5, 27.7s: acknowledged disconnect after refresh/before native invocation yields zero dispatch; 401/403/429/reset each one invocation, no auth/consent retry, safe Activity/uncertainty |
| `held-exchange.log` | 7/7, 34.1s: held exchange versus app/Connection/Owner generation change; oversize/redirect/invalid/lost exchange cannot replace old grant or replay code |
| `attempt-lifetimes.log` | 1/1, 7.9s: predecessor, provider denial, expiry, logout/new session, recovery invalidate pending flows while retaining working grants |
| `affected-checkpoint.log` | 7/7, 34.6s: corrected denied-endpoint 400, HTTPS origin, browser failed-input retention, CLI, refresh-token and scope omission, actual unknown expiry after 24h then auth rejection, local erasure |

The original comprehensive focused run `focused-checkpoint.log` completed **33 passed / 1 failed in 3.2m**: a new canonical endpoint guard returned safe 503 instead of intended denied-target 400. The guard's public category was corrected to TARGET_DENIED; the exact affected case and related status paths passed in `affected-checkpoint.log`. It is preserved, not reclassified as success.

Earlier persistence-fault attempts remain honest failures: `persist-fault.log` at file limit 32 did not trigger the intended write failure; `persist-fault24.log` failed startup as STATE_INCOMPATIBLE; `persist-fault-large.log` and `persist-fault-growing.log` faulted a later observation after rotation had already committed, so restart correctly remained usable. Only the final positive-control/fault pair proves an uncommitted rotated credential. Initial `build1.log` and `build3.log` had TypeScript integration errors corrected by `build1b.log` / `build3b.log`. Initial format/lint failed regex checks; later format/type cleanup also exposed an accidental extra receipt argument and a parenthesized object-arrow edit (`typecheck-checkpoint2.log`, `format3.log`, `typecheck-checkpoint3.log`); these were corrected before checkpoint. None are claimed as passing or as intentional behavioral REDs.

At clean checkpoint, `pnpm build` passed 5/5 (3 cached), 2.138s; `pnpm typecheck` passed 9/9 (6 cached), 2.608s; `pnpm lint` passed 5/5 (3 cached), 165ms. Logs: `build-checkpoint.log`, `typecheck-final-checkpoint.log`, `lint-final-checkpoint.log`. Biome reports a pre-existing optional-chain warning and pre-existing template-literal infos; no new lint errors. Cached tasks are recorded as cached.

## Independent review

Exactly two fresh fork-none actual-tool read-only reviewers ran in parallel against clean checkpoint `3ae23a46578b4f89d002a3b1d8371cc696a8a48b` and the fixed baseline. Both verified the actual checkout, source and nonempty diff, read the full standards/spec obligations, and ran no build/test/application jobs. No tracked edits were made until both original reports arrived. The Standards prompt included all twelve labelled Fowler heuristics and repository overrides/tooling exclusions.

## Standards

[Original report, preserved separately](reviews/t15-standards-original.md):

Reviewed `8b7277d2f5b8c9e3d67fa61628393d82a416cf4b...HEAD` at pinned HEAD `3ae23a46578b4f89d002a3b1d8371cc696a8a48b` (`feat: maintain independent upstream OAuth Connections (#24)`). Verified clean checkout, resolved baseline, nonempty diff, and unchanged HEAD after inspection. Read the supplied standards/contracts and actual changed source. No additional `CODING_STANDARDS.md` or `CONTRIBUTING.md` exists. No tests or runtime jobs executed; final full-suite validation remains pending.

Documented-standard findings:

- **P2 — Stale DNS polling defeats security-boundary verification.** `apps/cli/tests/upstream-oauth.spec.ts:1549–1554` reads `"const fileContents18 = await readFile(counter, \"utf8\")"` before polling; the callback repeatedly returns `"Number(fileContents18)"`. It cannot observe subsequent progress to four DNS resolutions. This conflicts with `AGENTS.md`’s meaningful behavior/security verification requirement and `docs/agents/workflow.md`’s verified-behavior requirement. Move the named awaited read inside the callback. The other two new polls read live state correctly.

- **P2 — HTTP cookie responsibilities enter shared business logic.** `packages/services/src/upstream-oauth.ts:152–170,519` parses the incoming Cookie header and returns a serialized `"HttpOnly; SameSite=Lax; Path=/api/"` response cookie. `docs/agents/architecture.md`, “Shared services and thin adapters,” assigns protocol adaptation to transport adapters; ADR 0010 preserves that boundary. Parse/serialize cookies in the HTTP adapter, retaining attempt binding and digest validation in the service.

- **P3 — Form-level errors bypass their owning form.** `apps/server/src/components/connections/upstream-oauth-manager.tsx:179,195` passes `"error={undefined}"` while rendering configuration submission errors outside `UpstreamOAuthForm`. `docs/agents/dashboard.md`, “Forms,” requires forms to own form-level errors. Pass the configure error into the form; retain container-owned operation/query errors separately.

- **P3 — Multiline arrow lacks an explicit block.** `apps/server/src/mutations/connections.ts:149–154` uses `"connectionResult(() => serverFns.connections.configureOAuth(...))"` across multiple lines. `docs/agents/code-style.md`, “Readability,” requires an explicit block and return. Biome does not enforce this rule here.

Judgement heuristic:

- **Possible Duplicated Code:** `apps/server/src/mutations/upstream-oauth.ts:14–27` repeats `connections.ts:26–39`: `"invalidateQueries(queryOptions.connections.list())"` followed by inventory invalidation. Share this established Connection mutation lifecycle to prevent divergent cache behavior.

Resolution: restored the named awaited counter read inside the poll callback; moved Cookie parsing and Set-Cookie serialization to the HTTP adapter while preserving service-owned digest/attempt validation; passed configuration errors to the dedicated form; used an explicit multiline block; shared Connection mutation cache invalidation through a focused lifecycle module. The poll correction has genuine public RED (expected four DNS calls, observed stale zero) then GREEN, 1/1 in 6.2s, in `review-poll-red.log` / `review-poll-green.log`.

## Spec

[Original report, preserved separately](reviews/t15-spec-original.md):

Reviewed the actual clean checkout `/Users/christian/.codex/worktrees/t15-upstream-oauth/patchbay`: HEAD `3ae23a46578b4f89d002a3b1d8371cc696a8a48b`, baseline `8b7277d2f5b8c9e3d67fa61628393d82a416cf4b`, nonempty three-dot diff. Live #24/#1 remain OPEN; blocker #13 is CLOSED.

- **P2 — An old rejection can disable successfully rotated credentials.** [consumer-tools.ts:154](/Users/christian/.codex/worktrees/t15-upstream-oauth/patchbay/packages/services/src/consumer-tools.ts:154) persists rejection using only Connection ID and credential generation. [upstream-oauth-credentials.ts:175](/Users/christian/.codex/worktrees/t15-upstream-oauth/patchbay/packages/services/src/upstream-oauth-credentials.ts:175) advances only credential revision during routine rotation; [connections.ts:429](/Users/christian/.codex/worktrees/t15-upstream-oauth/patchbay/packages/services/src/connections.ts:429) likewise handles probe rejection without checking that revision. An already-dispatched invocation/probe using the old access token can return 401/403 after another request commits a valid refresh, incorrectly marking the newer credential reconnect-required. Compare rejection writes against the rejected credential revision, including probe availability updates. D5 [line 84](/Users/christian/.codex/worktrees/t15-upstream-oauth/patchbay/docs/design/upstream-profiles-contract.md:84) requires: “Auth rejection marks that credential unusable/reconnect-required”; #24 requires: “Two named accounts remain independent through restart and valid credential refresh.”

No additional missing requirements or unasked scope identified in the reviewed implementation. Provider setup/catalog and real-account acceptance remain appropriately separate.

This was a read-only source review. I inspected the supplied focused/fault evidence; I ran no builds, tests, or application sessions. The complete final test gate remains pending.

Resolution: credential rejection persistence now requires the exact rejected credential revision; stale probe failures also cannot disable the newer tool observation. New public held-old-token invocation401 and probe403 cases both failed expected200/received503 before the correction, then passed 2/2 in 16.1s after it, including one refresh, unaffected other grant and restart with no replay. Logs `review-race-red.log` / `review-race-green.log`; fix commit `0b464d1`. This is a post-review genuine RED→GREEN pair, separate from the initial verticals. The controlled HTTP fixture gained a bounded held credential rejection, not an application hook.

A later typecheck caught a missing explicit presence guard on that optional fixture control (`review-typecheck.log`); it was corrected before the final review checkpoint. The combined corrected flow/browser/callback/native-gate/old-rejection run passed 6/6 in 37.7s (`review-fixes.log`). Final review-checkpoint typecheck passed 9/9 (8 cached), 478ms, and lint passed 5/5 (4 cached), 146ms (`review-typecheck2.log`, `review-lint2.log`). Both exact-delta followups verified clean, unchanged source `c1f4b070d250ee56452c0838b7bbcbf686924788` against `3ae23a46578b4f89d002a3b1d8371cc696a8a48b`, retaining all original obligations. The [Standards followup](reviews/t15-standards-followup.md) resolves all four documented findings and the duplication heuristic, with zero new findings. The [Spec followup](reviews/t15-spec-followup.md) resolves the credential rejection race, with zero new findings. Both ran only actual-tool read-only inspection and independently confirmed original report preservation. Followups are preserved separately verbatim.

Original totals: Standards four documented findings plus one judgement heuristic; Spec one finding. Followup totals: Standards zero remaining/new; Spec zero remaining/new. No finding is hidden or waived.

## Final verification

Final root `pnpm test` ran after both original reports, fixes, focused verification and both exact-delta followups, against source `c1f4b070d250ee56452c0838b7bbcbf686924788`. Log `/tmp/patchbay-t15-final-test.log`; exec session 88124 completed with **exit code 0**.

- **330/330 runtime cases passed in 28.6m**: all 293 existing cases plus 37 upstream OAuth cases. Turbo: 6/6 successful tasks, 4 cached, 28m33.865s. Runtime tests were executed, not served from test cache.
- **Cold/fresh-install cache regression passed 1/1**: 26,600.036083ms test, 26,649.820709ms runner. Five build tasks reported MISS and the cold-build public Owner journey passed; after deleting dependencies and build outputs and reinstalling with the frozen lockfile, all five build tasks reported HIT and the public Owner journey passed again. Zero failures, cancellations or skips.
- Only documentation changed during this gate. No source/build-output jobs overlapped it. No additional runtime verification was needed after the successful complete gate.

Final process audit (`/tmp/patchbay-t15-final-process-audit.log`) found zero surviving worker runtime/build/test processes. Actual tool versions remained Node v24.21.0 and pnpm 12.6.0. Root's separate package/upgrade jobs had not begun. Content/local-link checks and `git diff --check` passed; all four preserved review reports matched their source bytes.

Ordered source/evidence history before the final documentation commit:

1. `3ae23a46578b4f89d002a3b1d8371cc696a8a48b` — independent upstream OAuth feature and selected QA.
2. `0b464d1d7134caf099d5ce0ae1ad29ab20088b59` — revision-bound stale credential rejection correction and public RED/GREEN races.
3. `c1f4b070d250ee56452c0838b7bbcbf686924788` — Standards fixes and preserved original reports.

The final documentation commit adds followups and complete checks without changing the tested application source. Its full clean HEAD is reported in the worker handoff rather than self-referenced here.

## Selected developer QA and limits

Manually inspected the hydrated 1280×720 [desktop confirmation](artifacts/t15-upstream-oauth-desktop.png) and 390×844 [mobile confirmation](artifacts/t15-upstream-oauth-mobile.png), captured to ignored Playwright `testInfo.outputPath` then intentionally copied. Both show unverified identity, selected Connection/resource/scopes, provider coupling and visible confirm/cancel controls without clipping. An earlier desktop capture showed an entrance animation; the retained captures disable animations. This is developer QA, not Owner acceptance.

Retained artifact SHA-256:

- Desktop: `f2ea7c1034bf5e84a4bd3cdd46f6ed0d4429d62f0c2b3a075d7c84d3a6dc72c7` (1280×720, 64,901 bytes).
- Mobile: `e40c662e934eb320900d07ca9ff3edfa135999d1f8ef8edb8825e3a32045d01b` (390×844, 47,836 bytes).

Controlled OAuth does not establish actual Google/Notion consent, reliable provider account identity, real refresh/revocation families, arbitrary provider compatibility, external TLS infrastructure, consumer-client interoperability, unattended real bots or Owner acceptance. This slice reuses the shared TLS facade; it does not claim a distinct real TLS OAuth-provider trial. The 32-attempt cap is source-enforced but lacks a dedicated public cap test. Root separately owns exact packaged-release and retained-T14→T15 upgrade verification. Parent #1 remains open while those separate agreed criteria remain unmet.


## Root integration and retained release

Root integrated the four ordered worker commits as `9ab2b63`, `238babd`, `0a8d68e` and `fcb823b8441a3f2f0dcbea094ad3863c7ae6768e` on `codex/v1-integration`. Before adding this delivery evidence, the entire tree differed from clean worker `68f6954dead07cbc46730d6ca971082b9e15b414` only in the pre-existing orchestration selection ledger. Application/test/release-input trees exactly matched the reviewed and fully tested source `c1f4b070d250ee56452c0838b7bbcbf686924788`:

- `apps`: `869928a9a98469022fda582a3e44fe42c749fe72`.
- `packages`: `ade729488457091e43948520a2ca8220ab3fcd78`.
- `scripts`: `d87e57b19d9de5ca6aeb5c267d521435d017ea1a`.

Root independently read all four separately preserved review reports and the actual RED/GREEN and final gate logs. The final gate log is 64,113 bytes with SHA-256 `9b4c0acfe48275402379a010e807b1cac58f996d640fd902eac1c756f3341dd9`. Its 330-case runtime and subsequent cache results are recorded above; no independently measured whole-command wall time is claimed. The worker's session exited 0 and both worker and root process audits found no surviving owned runtime/build/test processes before root release work began. Root had visually inspected both selected QA images; final dimensions/bytes/hashes remained exactly those recorded above.

Sequential root checks passed: frozen install (0.052950708s); build 5/5 cached (Turbo 104ms); typecheck 9/9 cached (11ms); lint 5/5 cached (12ms), with a fresh root Biome check of 228 files in 97ms and no errors. The pre-existing optional-chain warning and two template-literal infos remain recorded. Cached results are not presented as fresh compilation. `pnpm release` passed in 78.138643875s.

The exact retained archive is `release/evidence/t15-c1f4b07/patchbay-0.1.0-darwin-arm64.tar.gz`: **261,759,803 bytes**, SHA-256 **`57e81c514b4b67836a51212103d48951edc4c32d2f53cf6ef21977553de39673`**. Root verified the retained copy against the assembled archive. This is the recorded macOS arm64 release, not Linux/container/cloud certification or public publication.

All **37/37 upstream OAuth cases passed from that independently extracted archive in 3.5m** (whole extraction/check/test/cleanup wrapper 259.492029834s). Every one of 1,241 symbolic links resolved within the extraction. `PATCHBAY_TEST_CLI` selected the extracted CLI for actual temporary-installation, browser, management CLI and consumer MCP processes, including OS-level persistence faults, restart, shutdown, callback and stale-rejection races. The private extraction was cleaned up. The actual packaged log is `/tmp/patchbay-t15-root-packaged.log`.

The retained **T14-to-T15 compatibility upgrade passed on its first execution in 133.805334958s** using both complete archives and their actual launchers. The old T14 installation first created two independently authenticated static MCP Connections, two groups, three browser authorizations sharing a client ID, a private CLI consumer profile, and an explicitly secured OpenAPI Connection which was imported and called before upgrade. T15 preserved exact pre-existing Activity rows/labels, stable IDs, operation security override/base path, tool fingerprints, independent static ciphertext and consumer access/rotating refresh authority. The same consumer profile continued without another enrollment through migration, server restarts and Owner recovery. The old OpenAPI credential also worked after a further restart and second Owner recovery. Observed totals: **seven MCP plus four OpenAPI intended calls, zero denied dispatches and twelve metadata-only history rows**, without cookies, foreign credentials or request/result payload canaries in history. No controlled clock was used; new upstream OAuth lifecycle/expiry/fault coverage belongs to the separate 37 packaged cases. The actual upgrade log is `/tmp/patchbay-t15-root-upgrade.log`.

Root metadata and exact commands are retained at `/tmp/patchbay-t15-root-final-gate.json`, `/tmp/patchbay-t15-root-checks.json`, `/tmp/patchbay-t15-root-archive.json` and `/tmp/patchbay-t15-root-public-checks.json`. All root release/package/upgrade checks passed without a verifier failure or retry. Six integrated Markdown files and 45 local targets passed content/link checks before this root section; changed documentation is checked again before commit. Final implementation completion does not establish provider-account consent, real client/bot compatibility, native login/reboot or subjective Owner acceptance. Parent #1 remains open.


## Tracker and managed cleanup

[#24 is CLOSED with all three criteria checked](https://github.com/christianalares/patchbay/issues/24#issuecomment-6380098278); readiness removal and exact completion evidence were read back. Draft PR42's updated title/body, draft state and pushed head were also read back. An initial metadata verifier compared the returned PR body to an incorrectly trimmed expected string and failed on the terminal newline; direct inspection confirmed the returned body exactly matched the original file bytes. The corrected exact-byte check passed without another PR mutation. Diagnostic `/tmp/patchbay-t15-pr-readback-initial-error.json` preserves that verifier mistake; it was separate from the successful release/package/upgrade checks.

The T15 managed worktree was archived once after checking the clean committed worker, zero owned jobs, exact root copies of all four review reports and both QA images, and the retained release's bytes/hash outside the worker directory. Artifact `01a16c44-afd5-7ec2-aa7c-e2a5179e3573` is `archived_worktree` for `/Users/christian/.codex/worktrees/t15-upstream-oauth/patchbay`; the checkout's removal was verified. Original reports retain their verbatim historical absolute source paths. After archival, those references are checked against the pinned original/followup Git source objects rather than claimed to be live checkout links. Current relative delivery/QA/report links remain available. The earlier T13 cleanup exception remains unconfirmed and does not block successor work. Parent #1 remains open.
