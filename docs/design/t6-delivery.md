# T6 — Independent group-bound consumer OAuth

Issue [#15](https://github.com/christianalares/patchbay/issues/15), under [spec #1](https://github.com/christianalares/patchbay/issues/1), [D3](consumer-oauth-contract.md) and [ADR 0014](../adr/0014-group-bound-consumer-oauth.md). Fixed implementation baseline `9bda94de1023032d9c363692ae0723db005b0acd`; managed checkout `/Users/christian/.codex/worktrees/t6-consumer-oauth/patchbay`. Actual shell/cwd, clean baseline, Node 24.21.0 and pnpm 12.6.0 were verified. Live parent/selected issue bodies/comments and closed native blockers #14/#4 were read. The historical initial-workspace prose is not the live issue state. Used implement, TDD and code-review skills; implementation and release integration have separate owners.

## Delivered boundary

`oidc-provider@9.13.0` owns OAuth protocol behavior and `@modelcontextprotocol/server@2.3.1` owns resource-server transport. Better Auth remains Owner-only. A native Node dispatcher routes consumer OAuth before Hono/Start consumes the body, using the existing listener/process/SQLite. The isolated provider strips caller forwarding headers, supplies only configured protocol, validates canonical Host and captures actual socket peers. Owner Origin/CSRF behavior remains separate.

Shared services atomically initialize generated Enrollment Passwords for existing groups at installation open and new groups at creation. IDs, generation and grants remain intact. Explicit Owner-password reveal is no-store, transient/masked in the dashboard and terminal/new-0600-file only in CLI. Ordinary group outputs/query caches carry no password. The dashboard and authenticated local-online/remote management CLI list independent authorizations and manage client pre-registration. Confidential registration secrets use the existing custody helper and do not enter lists.

Encrypted model payloads and enrollment copies use purpose/installation/epoch/record-bound AEAD and fresh nonces. Lookups and grant/UID indexes use separate HMAC purposes; signing/cookie keys persist encrypted. Reads recheck durable grant bindings, generation, current issuer/resource, revocation and finite expiry. Consumption is compare-and-set; consumed artifacts survive until expiry, and authorization tombstones persist. No synchronous SQLite transaction crosses an await. Same-origin restart retains authority; changed origin cannot rebase it. Missing installation or established consumer keys fail closed.

Every consent creates a fresh Grant, even one client/browser through A → A → B → A. Only that interaction's result grant can be loaded; there is no issuer-session grant fallback. Group proofs have distinct seven-day absolute entries and rotated opaque bundle handles. Every authorization displays explicit current-policy/continuing-delegation consent. Cancellation, silent requests, bad nonce/cookie/Origin or stale groups cannot issue authority. Codes last 60 seconds; access at most 300 seconds; rotating refresh has 30-day inactivity and authorization has 365-day absolute expiry. RFC 7009 revokes a whole authorization, independently of another grant with the same client ID.

The supported OAuth-only discovery/registration profile rejects OIDC, URL metadata fetching, unsupported callbacks/grants and external RP logout. Internal library group switching remains enabled with its actual cookie/XSRF check. A genuine Chromium regression showed the provider's automatic navigation form sends `Origin: null` under `Referrer-Policy: no-referrer`. Only `/oauth/authorize/UID` resume documents use `same-origin` referrer policy with `form-action 'self'`; enrollment/consent remain no-referrer. Canonical Origin is still required; no null-Origin exception exists. D3 records this bounded browser adaptation. Request logging does not record raw headers, Referer, OAuth queries or bodies.

Protocol bodies are byte-limited to 16 KiB with a five-second read deadline before queue admission, preserve duplicate parameters and reject malformed/wrong types. The shared coordinator admits at most 64 jobs with a five-second waiting deadline; it covers library adapter/session persistence and releases before response transfer or browser waits. Group changes share that coordinator. MCP authenticates every request before body/method classification, independently bounds bodies at 256 KiB, rejects batches, checks exact audience and client Origin, and supports protected legacy initialization and official SDK modern discovery.

## Public TDD and supplemental evidence

All acceptance tests use a built CLI/server with temporary installations, real controlled loopback OAuth callback listeners, actual browser consent and public management/MCP/OAuth interfaces. No private database row assertions, protocol endpoint mocks or automatic approval fixtures establish these results. `@modelcontextprotocol/client@2.3.1` is pinned for the official-client compatibility case. Clock tests enable the existing installation clock seam before process launch; provider expiry uses that real process clock.

Genuine RED → GREEN verticals (earlier focused counts are intermediate evidence, not the final-source run):

- Missing reveal route returned 404 instead of password-checked 401, then GREEN. Missing metadata/HTTP capability returned 404 instead of 503, then GREEN.
- Browser enrollment initially lacked its page and then repeated consent because the fresh Grant omitted the library's base scope; full two-client flow became GREEN.
- Foreign MCP Origin was accepted (200), then rejected (403). Pre-registration route was absent (404), then library-backed management registration became GREEN.
- Missing reveal UI/CLI custody and Settings registration controls became GREEN through public browser and CLI journeys.
- SDK accepted a legacy JSON-RPC batch (200); explicit profile rejection became 400 while a valid bounded request remained usable.
- Stalled chunked-body timeout initially left keep-alive; it now returns 408/connection-close without blocking an unrelated refresh.
- Old-origin registration initially remained usable (303); issuer/epoch-scoped protocol storage now rejects it (400) and old audience tokens (401).
- Ninety-six pipelined authorization starts initially all entered; bounded admission now produces safe 503/Retry-After and remains usable.
- At 1,000 unreferenced registrations, the provider's default temporary error was 400; safe capacity projection now returns 503 with guidance. A public clock/restart case verifies 20-peer/hour durability, spoof resistance, capacity, 30-day cleanup and a still-usable referenced client (33.8s). The 200-installation/hour threshold is implemented/source-reviewed, not publicly saturated: one real loopback socket peer reaches 20 first. No host alias or fake-peer facility was introduced.
- Creation-age-based client cleanup returned invalid_client at the exact authorization deadline instead of expired-token invalid_grant. Retention now starts a continuous unreferenced interval after usable references end, preserving the client for correct expiry handling before later cleanup.
- A nonempty consent preview exposed a missing Connection ID in the browser contract; current real Connection grants now render at desktop/mobile sizes, cancel issues no grant and the upstream fixture receives no request.
- Plain PKCE initially reached a 303 error redirect; explicit supported-profile validation now rejects it locally with 400. Raw OIDC aliases, remote metadata, non-code/form-post requests and POST authorization are rejected.
- The internal-form no-referrer regression produced a captured native `Origin: null`; scoped same-origin response policy now produces canonical Origin. Missing-Origin POST is 403, wrong XSRF is 400, native continuation reaches B consent and A access-only credentials remain usable.

Supplemental GREEN coverage includes code client/redirect/resource/PKCE/expiry/replay/concurrent exchange, simultaneous refresh and lost-response family invalidation, A/A/B/A independent grants/RFC 7009, proof fixation/nonce/second-browser/cancel/silent/forget, deletion with pending code/consent/refresh and name reuse, finite/inactivity/absolute deadlines, confidential Basic/POST clients, official SDK discovery/DCR/offline_access+prompt=consent/refresh/restart/modern negotiation, a Node HTTPS proxy seam with a local trusted CA and ordinary hostname/certificate checking (separate from the loopback browser journey), Owner recovery preserving Enrollment Password/proof/consumer and Connection credentials while prior Owner credentials fail, and safe redaction.

Three real SIGKILL rotation interleavings and a failed-write startup exercise fail-closed continuity through public calls. This does not deterministically inject a crash between every individual library/database save. Missing-binding/orphan rejection, record AEAD binding and absent consumer-key handling additionally receive source review; direct private-row corruption was not presented as public acceptance. An unread bounded token response allows another refresh and revision-checked group rename to complete; this verifies response-transfer independence, not exhaustive kernel-buffer/backpressure load testing. DCR capacity and queue saturation are separate public checks.

Selected [consent desktop](artifacts/t6-consent-desktop.png), [consent mobile](artifacts/t6-consent-mobile.png) and [masked Owner reveal](artifacts/t6-enrollment-desktop.png) screenshots were deliberately retained from ignored `testInfo.outputPath` output and all inspected. They show hydrated public flows, current Connection permission preview, continuing-delegation/expiry text, readable wrapped URLs and accessible actions without horizontal clipping. Screenshots are QA, not Owner acceptance.

## Scope and review residuals

Provider tool discovery/invocation and final request-start coordination are #16. The coordinator is shared/transport-neutral; #16 must join Connection/policy/definition changes and place final authority+one-use request-start after DNS immediately before native outbound request. No tool dispatch acceptance is inferred from initialization. Selected/Read-only modes are #17; Owner revoke UI/CLI #18; reset controls #19; consumer CLI #21; fresh restore epoch/repair #32. RFC 7009 is implemented here. Protocol responsibility boundaries and encrypted storage/CAS/orphan behavior were explicit independent-review targets; the reviewed fix splits the original large adapter into focused modules.

Actual Claude Code/Cursor/Raycast/ChatGPT/provider accounts, cloud reachability, unattended real bot and subjective Owner UX remain their published acceptance gates. Controlled clients, trusted local HTTPS and screenshots do not close those gates. Portable tests have no absolute dependency on a historical archive. Root owns a separate old-T5 launcher → final new package public upgrade check using the retained archive and final packaged tests; those prepared checks are not claimed as run here.

## Checkpoint and final verification

Checkpoint `9a6820688e7bba20453f277c1a78dfb12c1e8365` (`feat: enroll independent group OAuth clients (#15)`) was committed before invoking code-review. Both fresh actual-tool read-only agents independently inspected the nonempty fixed-baseline diff, with Standards given all twelve Fowler heuristics and the full standards inventory. Both original reports arrived before source edits. Pre-review frozen installation, build, typecheck (9 tasks, 1.517s), lint (5 tasks, 367ms), whitespace/content/28 relative-target checks passed; focused public OAuth **29/29 passed in 2.6m**. The prior full focused run was **28/29**, exposing the retention edge described above; it is not counted as a pass.

The original reports are preserved separately below. Final full-suite and review-delta results follow after verification.


## Original Standards report

Read-only audit of clean worktree `/Users/christian/.codex/worktrees/t6-consumer-oauth/patchbay`, pinned at `9a6820688e7bba20453f277c1a78dfb12c1e8365`. Both refs resolved; `git diff 9bda94de1023032d9c363692ae0723db005b0acd...9a6820688e7bba20453f277c1a78dfb12c1e8365` was nonempty. Inspected repository guides, glossary, relevant ADRs/contracts and changed code. No edits, installs, builds, tests or tracker mutations.

Documented-standard findings:

- **Unfocused adapter:** `apps/server/runtime/consumer-adapter.ts:45` combines key lifecycle, persistence adapter, provider configuration, middleware, Node dispatch and MCP handling in one 773-line function. This breaches `docs/agents/code-style.md:10` (“Keep functions and modules focused”). Extract focused protocol-persistence, provider-configuration and MCP-resource modules while preserving D3’s protocol boundary. Also a **possible Divergent Change** heuristic: `"new Provider"`, `"async node"` and `"async fetch"` have distinct reasons to change.

- **Validation outside the authoritative service:** `apps/server/src/server-fns/consumer.ts:15` defines registration-removal validation locally; `packages/services/src/consumer.ts:203` accepts an unchecked string, and Hono bypasses that schema. `authorizations` similarly omits service-level ID parsing. `docs/agents/data-access.md:5,17` requires shared operation contracts, authoritative service validation and wrapper reuse.

- **Form ownership/types:** The new OAuth, enrollment and reveal forms define their own defaults rather than receiving container defaults; `enrollment-reveal-form.tsx:15` also copies `{ currentPassword: string }`. `docs/agents/dashboard.md:21,23` assigns defaults to containers and requires schema-derived field types.

- **Invalid-state accessibility:** `apps/server/src/components/forms/oauth-client-form.tsx:58,85` renders errors without binding `aria-invalid`; its Select controls omit error/invalid-state wiring. This breaches `docs/agents/dashboard.md:25`.

- **Untyped response boundary:** `apps/server/src/consumer.tsx:38` consumes `response.json()` as implicit `any`, including `result.error?.message`. Parse an `unknown` response contract before use, as required by `docs/agents/code-style.md:16` and `data-access.md:7`.

- **Nested awaited operations:** `apps/cli/src/oauth-client-command.ts:40`, `apps/server/runtime/start.ts:202,220,247` and numerous new test assertions nest awaited results inside parsing/transformation. Name intermediates per `docs/agents/code-style.md:7`.

Additional judgment heuristic: **possible Duplicated Code**—the identical `"Content-Security-Policy"` value appears in `consumer-adapter.ts:336` and `consumer-interactions.ts:48`. Give the shared response-security policy one owner.

## Original Spec report

- **[P2] Browser DCR cannot read successful registration responses.** D3 line 57 requires: “Registration, token, and revocation support browser OAuth clients with non-credentialed CORS.” [consumer-adapter.ts:350](/Users/christian/.codex/worktrees/t6-consumer-oauth/patchbay/apps/server/runtime/consumer-adapter.ts:350) sets CORS headers only for OPTIONS. The pinned provider’s registration POST has no CORS middleware. A cross-origin browser client therefore passes preflight and creates a registration, but cannot read its client ID/secret. The Node SDK test does not exercise this browser restriction. Add actual-response CORS and verify a browser DCR fetch.

- **[P3] Registration retention starts when cleanup notices inactivity.** D3 line 89 says: “Remove unused registrations after 30 continuous days without a usable authorization reference.” [consumer.ts:159](/Users/christian/.codex/worktrees/t6-consumer-oauth/patchbay/packages/services/src/consumer.ts:159) instead records `Date.now()` when pruning first encounters an unreferenced client. After RFC 7009 revokes its final authorization, an idle installation can wait 31 days; the next authorization request still accepts that registration and starts another 30-day retention interval. Record or derive when the last usable reference ended, then apply cleanup against that deadline.

No unasked scope creep found. The documented dispatch, Owner revoke/reset, consumer CLI, restore and real-client acceptance deferrals match the published boundaries.

Read-only audit: verified actual cwd, clean status, both refs, commit list and nonempty `git diff 9bda94de1023032d9c363692ae0723db005b0acd...9a6820688e7bba20453f277c1a78dfb12c1e8365`. Reviewed live #1/#15 bodies/comments and native closed blockers #14/#4; #1 remains OPEN. HEAD remained pinned at `9a6820688e7bba20453f277c1a78dfb12c1e8365`. No edits, installs, builds, tests or tracker writes performed; inspected the supplied 29/29 passing log.

## Review response

Split durable protocol storage/key custody, provider configuration and protected MCP resource handling into focused modules; the native adapter owns bounded transport/middleware and dispatch. The shared consumer profile owns CSP/scopes/auth-method values. Shared browser-safe schemas now govern registration removal, service-level group IDs, enrollment form input and action responses. All three forms receive container defaults and derive their input types; OAuth fields/selects expose invalid/error associations. The action fetch parses unknown JSON before accessing it and restricts its resume location to the same origin. CLI/Hono/tests name awaited results before transformations; the controlled browser helper now waits directly for explicit consent, retaining the actual automatic library transition.

Both Spec findings received genuine new public RED cases: browser DCR failed with a native Fetch TypeError, and an idle restart 31 days after RFC 7009 still accepted registration with 303. Actual registration POST now emits non-credentialed CORS, and retention derives its deadline from durable creation and the latest reference's actual revocation/expiry, rather than observation time. Group deletion tombstones its authorizations atomically; repeated revocation preserves the first revocation timestamp. The two new cases plus Owner forms, deletion and absolute expiry passed **6/6 in 23.4s** after these fixes. Review-fix commit `96a3d2dcd32724ed2a47ff217f0d026b273a911b` contains these changes. The full focused suite passed **31/31 in 2.7m**; typecheck passed 9 tasks in 3.085s and lint passed 5 tasks in 153ms. Both same-axis exact-delta reviews below report zero outstanding findings.

## Final Standards report

Standards delta review: **no remaining findings in the reviewed delta**.

Read-only inspection verified the clean worktree, both refs and nonempty comparison:

`git diff 9a6820688e7bba20453f277c1a78dfb12c1e8365...96a3d2dcd32724ed2a47ff217f0d026b273a911b`

HEAD remained pinned at `96a3d2dcd32724ed2a47ff217f0d026b273a911b`.

All six original documented findings are addressed:

- Protocol persistence, provider configuration and MCP resource handling now have focused modules; the native adapter owns transport/middleware.
- Shared ID contracts are parsed authoritatively by services and reused by Start/Hono entry points.
- Containers supply defaults for all three forms; reveal input derives from the registered contract.
- OAuth inputs and Select triggers expose invalid state and associated errors.
- Consumer action responses are parsed from `unknown` before use, with a same-origin resume check.
- CLI, Hono and changed public tests name awaited intermediates before transformations.

The CSP duplication is resolved through `consumerContentSecurityPolicy`. The original possible Divergent Change concern is addressed by the responsibility split.

Reviewed the additional CORS, registration-retention and group-revocation delta against the same repository rules and twelve smell heuristics. No new actionable documented breaches or heuristic findings identified. This is a source review; no edits, installs, builds, tests, tracker writes or subagents were performed.

## Final Spec report

Zero outstanding Spec findings in the exact delta.

- **Browser DCR resolved:** [consumer-adapter.ts:61](/Users/christian/.codex/worktrees/t6-consumer-oauth/patchbay/apps/server/runtime/consumer-adapter.ts:61) adds non-credentialed CORS to actual registration POST responses, satisfying D3 line 57. The new Playwright test reads the registration receipt from another origin.
- **Retention resolved:** [consumer.ts:153](/Users/christian/.codex/worktrees/t6-consumer-oauth/patchbay/packages/services/src/consumer.ts:153) derives cleanup from registration creation and the latest durable reference end time, satisfying D3 line 89. Repeated revocation preserves its original timestamp; group deletion tombstones authorizations atomically. The new idle/restart regression covers the reported failure.

No new missing requirements, unasked scope or semantic regressions identified in the provider/store/resource extraction, shared validation, forms or response handling. Independent grants, explicit consent, exact resource binding and Owner separation remain intact.

Read-only audit: verified actual cwd, clean status, resolved refs and nonempty `git diff 9a6820688e7bba20453f277c1a78dfb12c1e8365...96a3d2dcd32724ed2a47ff217f0d026b273a911b`; inspected pinned source and supplied RED/GREEN logs. HEAD remained `96a3d2dcd32724ed2a47ff217f0d026b273a911b`. No edits, installs, builds, tests or tracker operations performed. The inspected focused log was still running; full-suite/package verification remains pending.

Review totals: Standards originally six documented findings and two heuristic labels (one overlaps the adapter-focus finding), now zero outstanding; Spec originally two findings, now zero outstanding. No cross-axis ranking.


## Final-source checks

Application and test source is fixed at `96a3d2dcd32724ed2a47ff217f0d026b273a911b`; later delivery changes only update this record and selected QA artifacts. Its `apps` tree is `80e880d1dc6de2cea47fcba05927f30a6ef44e8a`, `packages` tree `84ec7eb36a0056b0ede1bca471b1aadfaf16ec30`. Ordered implementation commits are `9a6820688e7bba20453f277c1a78dfb12c1e8365` then `96a3d2dcd32724ed2a47ff217f0d026b273a911b`.

- `pnpm install --frozen-lockfile`: passed on final source, 20ms; existing installation, not presented as a fresh dependency install.
- `pnpm build`: passed during review fixes (5 tasks, 2.105s); final typecheck also rebuilt affected server outputs.
- `pnpm typecheck`: passed, 9 tasks (3.085s).
- `pnpm lint`: passed, 5 tasks (153ms); one informational test template suggestion, no warning/error failure.
- `pnpm --filter @patchbay/cli exec playwright test consumer-oauth.spec.ts`: passed, 31/31 (2.7m).
- `pnpm test`: passed at final application/test source. **108/108** public installation/browser cases passed in **9.3m**; Turbo reported **6 successful tasks**, **4 cached**, **9m17.423s**. The subsequent cold/fresh-install cache regression passed **1/1 in 26.337759s**, with **5 MISS** on the cold build and its public Owner journey, then **5 HIT** after the fresh frozen dependency install and the same public journey. **Zero skipped/cancelled/failed** cache cases. Cached task logs are not described as fresh builds; the separate regression supplies that evidence.

Complete command output is retained at `/tmp/patchbay-t6-frozen-final.log`, `/tmp/patchbay-t6-review-build.log`, `/tmp/patchbay-t6-review-typecheck.log`, `/tmp/patchbay-t6-review-lint.log`, `/tmp/patchbay-t6-focused-review.log`, and `/tmp/patchbay-t6-full.log`. Earlier RED/supplemental logs remain `/tmp/patchbay-t6-*.log`; failures are distinguished from passed reruns above. Root owns the separate final release/archive/public-upgrade evidence, which is not inferred from these source checks.


Final full-run QA replaced the three selected PNGs with artifacts captured at `96a3d2d`, and all three were inspected again. SHA-256: consent desktop `de9c28de4b2cf86be7f0c0525f7bd12f7c5605649abdc3a91c0e150d14de60d1`; consent mobile `2b35d6abed7a442d71e5f4c664b0a2696e8b5c84931234b53206eb36fbfe3ed2`; masked reveal `58316f2964521cf9b56654664d5433f9d794c457b6d0e49391e4b51c7fac3756`. Root independently inspected the same final hashes. These are controlled-fixture developer QA only.

Cleanup audit: no owned CLI/server/cache-test processes remained after the final command. Four temporary refactoring helper scripts were removed; complete check/RED logs remain available for the integrator. Generated build/cache/test output stays ignored, with only the three selected QA PNGs deliberately versioned. No real installation, account, primary checkout, tracker or release artifact was mutated by this worker. Application/test/release inputs have no changes after `96a3d2d`; final delivery edits only this record and QA artifacts. Final whitespace, Markdown/fence and relative-link checks passed before the clean evidence commit. No package, historical-archive upgrade, third-party client, provider-account or Owner-acceptance success is claimed here.

Full-output SHA-256: `/tmp/patchbay-t6-full.log` → `f70e5c8db457afbfe4ab7f7b249f3154df8f86f9eafbf6b8cf7ec9476ef9e3ee`; `/tmp/patchbay-t6-focused-review.log` → `cfe81fd2b2a73354b35711bad78570146534af0076a6a56bcb37b3f70b11bbda`.

## Independent integration and packaged verification

The orchestrator integrated the ordered worker commits as `fbb6801`, `af92fcc` and `2dc552d` on `codex/v1-integration`. Before adding this evidence, the worker final and integration trees differed only in the orchestration ledger; application, test and release inputs matched exactly, including the `apps`/`packages` tree hashes above. Frozen installation passed (152ms, 37 reused packages, zero downloads). Build restored 5 cached tasks (80ms), typecheck restored 9 (12ms), and package lint restored 5 (11ms). A fresh root Biome check passed across 163 files (79ms, one informational suggestion). These cached checks are distinguished from the worker's full run and cold/fresh-install regression.

`pnpm release` passed; complete assembly output is `/tmp/patchbay-t6-release.log`. The exact retained macOS arm64/Node 24 archive is `/Users/christian/dev/own/patchbay/release/evidence/t6-96a3d2/patchbay-0.1.0-darwin-arm64.tar.gz`, **259,391,932 bytes**, SHA-256 **`96d0e4269e37a7ddbeb76e5e4054183482a8cac3029c83b53cccffc350935623`**. Source and retained-copy size/hash match. The application/test source is the reviewed `96a3d2d`; later evidence changes do not alter the package inputs.

Independent outside-repository extraction verified all **1,241 symbolic links** resolve inside the extracted package. Five portable public cases passed against its packaged CLI entry in **23.4s**: official pinned SDK discovery/DCR/offline consent/refresh/modern MCP; CA/hostname-verified HTTPS and Secure cookies; Owner recovery preserving consumer/proof/Connection authority while old Owner authority fails; access-only internal group-switch forms with Origin/XSRF; and actual cross-origin browser DCR. Full output is `/tmp/patchbay-t6-packaged-tests.log`. The existing public fixture uses `PATCHBAY_TEST_CLI`; portable tests do not depend on a local historical archive.

The separate historical upgrade passed using the retained pre-OAuth T5 archive (254,701,918 bytes, SHA-256 `88a5bd0c9e924cdb26629c7817f247bac1006843edde5abbb2d75d6816e66654`) and this exact new archive, both extracted outside the repository with contained links. Initial one-off harness attempts are preserved honestly: missing temporary-folder ESM configuration stopped browser test loading; a subsequent run completed both upgraded-group browser flows but exhausted the documented ten-password-check/five-minute shared budget; the explicit 429 assertion then assumed the management error envelope instead of the auth endpoint's top-level `code`. Those harness assumptions were corrected without application/archive changes. The complete passing run asserts persisted 429/Retry-After, advances the already-approved external process clock by 310 seconds and continues through successful login/recovery; it does not reset counters or modify private application state. Full output is `/tmp/patchbay-t6-upgrade-complete.log`.

The launcher-only old-to-new sequence created two independent groups and shared Connection grants with the old release, then upgraded the same durable directory/origin. Group IDs, generations, revisions and grants survived exactly; the new release atomically supplied distinct password-checked/no-store Enrollment Passwords. Real controlled loopback clients and browser consent completed for both old groups, with protected initialization, refresh, cross-group denial and management denial. Wrong password proof failed safely; ordinary output stayed secret-free. Restart preserved enrollment material and policy; editing/deleting/recreating one group left the other intact and did not revive identity or secrets. Local Owner recovery invalidated both old Management Credentials while preserving remaining groups/enrollment and both independently credentialed Connections. Exact fixture traffic showed five discovery calls with the expected credential markers and no Owner cookies or Management Credentials upstream. Temporary extracted releases/installations/browser inputs were disposed after the passing run.

Root independently inspected all three selected final-source QA images at the recorded hashes: readable consent/current Connection grant/continuing access at desktop and mobile sizes, no horizontal clipping, and masked Owner reveal with separate private-password/public-URL guidance. This remains developer QA. Real clients/provider accounts, publication, other platforms and Owner acceptance retain their own gates.
