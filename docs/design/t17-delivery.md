# T17 — Provider Catalog discovery and offline availability

Implements [#26](https://github.com/christianalares/patchbay/issues/26) against fixed baseline `978b643cedc3292460588fecaa4da57608803d3d` in `/Users/christian/.codex/worktrees/t17-provider-catalog/patchbay`.

## Authority and scope

The actual first tool probe confirmed zsh, the assigned checkout/Git root, exact clean baseline, writable files and pnpm 12.6.0. Effective full filesystem/network access and approval never required no sandbox override. Root owns integration, push, PR/tracker state, packaging, retained-installation verification, archival and subsequent selection. This worker made no tracker writes, pushes, primary edits, new orchestrator or linked application sessions.

Read the complete standalone handoff, actual repository rules/glossary/guides, implementation handoff, live parent #1 and selected #26 with comments/native blockers, ADR 0017 and D4–D8 contracts, integrated T14–T16 source/delivery, exact implement/TDD/code-review skills and workflow/tests/mocking references. Both blockers #13/#7 were CLOSED; #26 was OPEN/ready. Checked Node 24.21 official crypto/worker APIs and the installed public APIs used here. Existing UI primitives were reused.

## Delivered boundary

The Owner browses versioned bundled, signed-source and installation-generated local identities. Remote sources start unconfigured, with no requests or schedule and no false refresh success. Source preview displays exact URL/catalog ID/full Ed25519 fingerprints; committing requires the reviewed confirmation and current configuration revision. One active source preserves per-catalog origins/history/floors across URL/key/enable/remove changes. No default publisher or feed is fabricated.

Strict JSON, canonical source bytes, pure Ed25519 domain-separated signatures, compatibility and bounded OpenAPI schema compilation use the existing D5 facility: two workers total, 64 MiB old-generation limits, one-second jobs, no unbounded queue, 30-second refresh budget. Fetches use a separate bounded 16 MiB streamed/decompressed envelope, 8 MiB payload, 256 combined entries, depth 32, 128 KiB metadata/4 MiB embedded-description bounds, 10-second single-attempt DNS-pinned HTTP(S), no redirects or ambient credentials. Controlled development requires a labelled literal-loopback listener/origin/source; a separately trusted certificate exercises ordinary HTTPS verification.

Accepted snapshots publish cache, validation/quarantine/withdrawal outcomes, sequence/digest/time and Provider floors in one atomic SQLite row write after all network/worker work. In-memory success follows the completed write. Revision reuse/rollback, sequence equivocation, expiry and backward clocks fail safely; quarantine retains its floor, omission/withdrawal requires a greater revision for reintroduction, 304 cannot renew expiry, and key removal re-verifies cached signatures. Cache compatibility is rechecked under the current runtime. Source-generation checks defeat held old refreshes. Cancellation and shutdown abort source/workers; process restart releases claims and labels interrupted attempts.

Scheduling uses durable six-hour-plus-jitter next attempts and coalesced one-per-minute manual refresh. Failure does not retry automatically or run on a consumer call path. Cached supported choices remain browsable and usable with explicit stale-revision acknowledgement. Local import/edit/fork creates complete immutable snapshots, separate generated UUIDs and parent provenance; withdrawal preserves references. Release-owned seed plumbing is present; required Notion/Gmail/Calendar data remains T19–T21.

New creation previews and confirms the exact selected origin/Provider/revision/digest/setup, target/protocol/network/auth, account/resource and stale decisions. Each Connection stores an independent immutable raw source snapshot plus validated runtime setup and encrypted credential binding. Refresh only changes choices and pending candidate identity; it cannot change saved targets, credentials, grants, policy, live tool discovery or active setup guidance. Catalog OAuth guidance reuses T16's state-aware compiler and labels actual immutable provenance. Existing Connection update preview/prepare/apply remains [#27](https://github.com/christianalares/patchbay/issues/27).

## Public grammar

Dashboard `/catalog` uses registered Start operations, queries/mutations, dedicated TanStack forms and typed pushmodal overlays. Failed forms retain input. Remote-profile and authenticated URL CLI use the same services:

```text
patchbay catalog list|source-preview|source-set|refresh|create-preview|create|fork|withdraw --profile NAME [--input-stdin] [--json]
patchbay catalog import --profile NAME --document PATH [--id LOCAL_UUID --revision N] [--json]
```

Management operations under `/api/management/v1/catalog`:

- `GET /` browses safe Provider/source projections (`definitionJson` is exact canonical definition JSON).
- `POST /source/preview`: `{revision,source:{url,catalogId,publicKeys,enabled,development}|null}`; `publicKeys` are one/two canonical unpadded base64url DER-SPKI public keys. `POST /source` adds the returned `confirmation` digest.
- `POST /refresh` returns accepted/unchanged plus sequence only after commit. Catalog requests have a dedicated 35-second CLI deadline; ordinary management remains 15 seconds.
- `POST /create/preview`: `{origin,providerId,revision,digest,setupId,name,network,allowPlaintextCredentials,acknowledgeStale,account,resource,secret?}`. `POST /create` adds its exact `confirmation`.
- `POST /local/import` accepts raw strict UTF-8 JSON up to 8 MiB; editing uses `?providerId=LOCAL_UUID&revision=N`. New IDs are generated by the installation. `POST /local/fork` accepts an exact selection; `/local/withdraw` takes `{providerId,revision}`.

Connection receipts add `catalog:null` for manual Connections or safe `catalog.applied` identity/decisions/provenance plus a separate immutable `pending` candidate identity. Full raw/validated applied definitions remain private installation snapshots; no saved credentials enter catalog/guidance/public projections. Large import has its own intake and does not increase ordinary 16 KiB management/CLI JSON limits.

## Genuine public RED → GREEN and retained failures

All application behavior uses a built running installation with temporary durable state, controlled ephemeral Ed25519 signer/catalog and independent HTTP(S)/OAuth fixtures, public Owner/browser/profile CLI/consumer MCP operations and external process/clock/timer/OS file-size controls. No private database-row assertions, internal service mocks or production-only clock/debug hooks were introduced.

Logs retain actual iterations under `/tmp/patchbay-t17-`:

1. `red1` missing GET (404) → `green1` unconfigured Owner-only honest status.
2. `red2` missing development flag, then `red2-behavior` missing source route → `green2c` signed 41→42 additions; `green2` was an installed-Zod `.omit()` runtime error, not a selector success.
3. `red3` missing creation route → `green3` independent pinned Connections, pending r2 and stale acknowledgement.
4. `red4` missing local import → `green4` import/fork/edit/withdraw provenance.
5. `red5` missing CLI → `green5`/`green5b` browser failures from wrong modal API names → `green5c` real profile CLI/dashboard creation. Installed `pushModal`/`popModal` corrected the mistake.
6. `red6` initially failed earlier in creation; `red6-boundary` isolated undefined optional fields in preview canonicalization. `red6-guidance` then reproduced absent saved guidance → `green6` pinned catalog OAuth provenance/reference.
7. `red7` backward clock returned a rate limit → `green7` clock-repair category before network.
8. `red8` valid `constructor` catalog identity collided with object prototypes → own-entry checks and `green8b`. `types8` and the first `green8` were actual mechanical replacement/type/runtime failures and remain retained.
9. `red9` restart left a running result → interruption state. First `green9` then exposed shutdown taking 5064.55 ms because cancellation waited for the grace timer; `green9b` cancels immediately and passes crash/shutdown behavior.
10. `red10` exposed default insertion into the visible JSON while its digest covered absent fields → `green10` retains exact canonical raw definition bytes alongside validated runtime data, including independently worked numeric OpenAPI key ordering.
11. `red11-fault2` passed the strengthened storage case but failed cancellation (source stayed open) → `green11` propagates Owner request cancellation and releases the claim.
12. `red12` allowed an unknown caller-chosen local UUID → `green12` restricts editing to existing generated identities.
13. `red13` exposed an outage before signed expiry remaining falsely fresh → `green13` durable failed-check staleness and explicit acknowledgement before cached creation.
14. `red14` accepted an unsupported OAuth `file:` issuer → `green14` bounded HTTP(S) issuer/resource authority validation even for Owner-local data.
15. `red15` disguised revoked Owner authority as a source failure (503) → `green15` retains the actual 401 and unchanged cache.
16. `red16` lost the selected recipe when saving OAuth app details → `green16` pins that original Provider reference in the existing setup lifecycle and ignores later catalog guidance.
17. `red17`/`red17c` exposed a scheduled backward-clock check returning before durable failure/rescheduling. The strengthened external preload proves the already scheduled callback consumed its one-shot trigger, then observes the incorrect public `accepted` result. `red17b` is separately retained as a misplaced test-import `ReferenceError`. `green17` records the scheduled clock failure/next attempt through the ordinary completion path; singleton assignment precedes attempt execution so immediate failures release the claim too. All five affected scheduling/clock/coalescing/cancellation/revoked-Owner cases pass.

Supplemental `safety1` passed four first-run cases (24.6s); it is not claimed as RED. `schedule` passed actual external Date-and-timer scheduling/restart (7.7s), rather than assuming Date-only changes advance timers. `public-extended` initially failed because the harness supplied an Enrollment Password in a remembered browser; `public-extended2` passed after using the actual remembered-proof state (2/2,15.4s). That scenario proves Connection/target/credential continuity and re-enrollment after the two-day jump, not unattended continuity of the same consumer token. It now explicitly grants/searches/describes/calls both independent Connections before and after outage/restart (four original-target invocations); the changed endpoint receives zero requests. The controlled HTTPS case passed separately with a trusted CA.

`storage-fault1` initially proved write-limited refresh preservation and later unrestricted acceptance. The strengthened `red11-fault2` additionally asserts that the limited process actually fetched the changed source before failure, then sees sequence 41/one Provider after restart, and accepts the identical 41-Provider payload unrestricted. This is an OS write-fault/atomic-state test, not physical power-loss certification. All initial build/type/Zod/format/harness failures remain in their original logs; later passes do not erase them.

## Review and final gates

Frozen installation passed (`/tmp/patchbay-t17-install.log`). Pre-review typecheck passed all nine tasks (`typecheck-checkpoint-final.log`); lint passed all five tasks with the pre-existing tool-policy warning and two consumer-test infos (`lint-checkpoint.log`); build passed all five tasks (`build-checkpoint.log`). The initial focused checkpoint passed 19/19 in 1.9 minutes (`focused-pre-review.log`). The later 23-case checkpoint passed 22 and failed one in 2.2 minutes (`focused-checkpoint.log`): its trust-case expectation still assumed failed verification left the cache fresh. Only expected `stale:true` was corrected; full revision/digest/provenance/definition equality was retained. The affected case passed 1/1 in 6.5 seconds (`focused-stale-expectation.log`), followed by the complete corrected focused run passing 23/23 in 2.2 minutes (`focused-checkpoint-final.log`). The final scheduled-clock strengthening and complete post-review root runtime/build-cache gate are recorded below once consumed.

Selected actual `testInfo.outputPath` screenshots from the hydrated profile-CLI/dashboard case are tracked as [desktop](artifacts/t17-catalog-desktop.png) and [mobile](artifacts/t17-catalog-mobile.png). Both were opened and visually inspected: navigation/actions wrap, text remains contained, catalog identity/provenance is visible and the case asserts no horizontal overflow at 1280/390 widths. The same case checks failed import input retention and creates the exact revision through CLI and browser. This is normal fixture developer QA, not Owner acceptance.

The final scheduled-clock fix passed typecheck (9/9 tasks, `types17.log`), build (5/5 tasks, `build17.log`) and the affected five public scenarios (`green17.log`). Formatting and local README/delivery link/content/whitespace checks passed. Logs retain the common `/tmp/patchbay-t17-` prefix.

The clean implementation checkpoint is `cc06ec0ade377fd9493b06fdf7a0b7dfb167a990`; the fixed baseline resolves, its three-dot diff is nonempty (53 files including generated migration metadata/tests/QA), and its commit list contains the one implementation commit. Exactly two fresh `fork_turns:none` actual-tool read-only reviewers ran in parallel. Both independently verified the checkout and reviewed the committed diff; the Spec reviewer fetched live #1/#26 and closed blockers #13/#7. No tracked edits occurred until both original reports returned.

### Standards review

The [verbatim original](reviews/t17-standards-original.md) contains five documented-standard findings: dashboard import masked authorization failures, existing Select/Checkbox primitives were bypassed, handled errors bypassed `tryCatch`, awaited intermediates were unnamed, and contract subsets were copied. It also identifies two judgment calls: repeated origin lookup and duplicated fixture signing. The fixes preserve typed safe import failures, reuse supported controls, name results, follow shared error handling/derived contracts, and share those two concrete repeated responsibilities. The [same reviewer's verbatim exact-delta follow-up](reviews/t17-standards-followup.md) resolves all five documented findings and both judgments, with zero new findings and zero outstanding.

### Spec review

The [verbatim original](reviews/t17-spec-original.md) contains two P1 findings (a concurrent source selection could overwrite another origin's accepted floors; cache validation deadline exhaustion could prevent startup) and two P2 findings (raw quarantined cache was skipped on restart; unsupported fixed OAuth parameters appeared compatible). Source selection now merges only its reviewed history into the current state after its conflict checks. Startup retains a recoverable catalog availability boundary around seed validation, reconsidering retained non-withdrawn raw definitions under the installed runtime. Catalog validation shares D5's restrictions on reserved authorization/callback parameters and scope values. The [same reviewer's verbatim exact-delta follow-up](reviews/t17-spec-followup.md) resolves all four original findings, with zero new findings, scope creep or outstanding obligations.

### Review regression evidence

`red-review-parameters-auth.log` reproduces both unsupported OAuth compatibility and the revoked Owner browser remaining on the protected catalog page. The first `green-review-parameters-auth.log` passed the authorization regression but failed two harness expectations: a valid catalog incompatibility maps to HTTP 503 rather than the assumed 400, and preserving the actual safe service error changed the expected browser text. After correcting only those expectations, `green-review-parameters-auth2.log` passed all three cases (15.6 seconds), including the existing full browser/profile-CLI journey.

The first source-race attempt failed an earlier setup/budget precondition; `red-review-source-race2.log` diagnosed a concurrent refresh failure before any floor assertion. Neither is claimed as floor-loss evidence. The shared D5 worker facility resolved a job before its worker termination released its active slot, so the next job in a concurrent refresh could fail busy. Job completion now awaits its own worker termination/slot release; the global maximum remains two, with the same processing/memory bounds and no queue. `types-review2.log` then retained an actual TypeScript narrowing failure in the validation refactor, corrected with a named narrowed target before the callback. `red-review-source-race3.log` finally reproduces floor loss after asserting both operations returned 200 in refresh-then-selection order: the original origin regressed from revision 2 to 1. The fixed merge passes that case, reselects sequence 42 and rejects a replayed sequence 41 (`red-review-cache-reconsideration.log`, source case PASS).

`red-review-cache-budget.log` reproduces the startup exit using an external standard `AbortSignal.timeout` preload that shortens the 30-second budget to one millisecond. This is a public process/timer-fault availability proof, not a measurement claiming a particular catalog exhausts 30 real seconds. After making seed validation recoverable, the process reaches readiness and its applied Connection snapshot remains identical; the same test then fails because the next ordinary restart leaves the raw definition quarantined (`red-review-cache-reconsideration.log`). Retrying retained raw definitions fixes that second boundary. The complete post-review focused run passes all 27 cases in 2.7 minutes (`focused-post-review.log`, consumed exit 0); typecheck passes 9/9 tasks, lint 5/5 and build 5/5 (`types-review4.log`, `lint-review4.log`, `build-review4.log`, each exit 0).

Current-code screenshots were refreshed from the passing browser case and visually opened again: desktop 68,314 bytes (`sha256:c1b28e37e9617bf6c2fb3ac293d8a6a44c53674cbf34a39ebcaee5baa9c48a1c`), mobile 66,043 bytes (`sha256:6fdfdf7fbee3fb65dd78a87eeba6a8d5b939be40488a9b6278ca14d32fecffb1`).

Both follow-ups used actual tools against clean fix commit `32c46378d715091d69b0cbd9591f458d3c23670a` and retained every original obligation. The ordered implementation commits are `cc06ec0` then `32c4637`; the latter includes the preserved original reports, review fixes, regressions and current-code QA. Documentation commit `e4b4744` preserves the first follow-ups. No tracked changes occurred while the follow-ups ran.

### Complete gate attempt 1 and fixture correction

The actual root `pnpm test` at `e4b474443c5b66907bc5b9e5c068368787132448` completed with exit 1: 365 runtime cases passed and three failed in 32.9 minutes (Turbo 5/6 successful tasks, five cached; 32m51.928s). Its wrapper waited for the whole command: 2026-10-24 07:04:24.925062–07:37:16.938596 UTC, 1972.014 seconds. The complete original log/result remain `/tmp/patchbay-t17-full-test-attempt1.log` and `full-test-attempt1-result.json`. Because the runtime task failed, the root script's subsequent `test:build-cache` phase was not reached.

All three failures came from existing receipt-to-input fixtures: `management.spec.ts:87`'s final stack identifies the CLI `edit` call at line 160 returning `INPUT_INVALID`; `tool-policies.spec.ts:271`'s route/account cases expected PATCH 200 and received 400. They spread the newly additive read-only `catalog:null` receipt metadata into strict writable Connection settings. The actual three Playwright error contexts were preserved separately under `/tmp/patchbay-t17-full-test-attempt1-<case>-error-context.md` before any further run. No files were edited and no jobs overlapped the complete failing attempt.

The correction projects out `catalog` in those two fixture inputs and explicitly checks that these manual Connections have `catalog:null`. It preserves every existing CLI journey and policy invalidation/stale-write/invocation assertion. Strict production schemas and catalog pin authority are unchanged. A read-only inventory of other settings/receipt spreads found explicit writable fixture settings or identity/revision helpers in the other audited cases; no broad input filter was introduced. The three affected public journeys pass 3/3 in 16.3 seconds (`green-fixture-receipts.log`, consumed exit 0), with typecheck 9/9 tasks and lint 5/5, both exit 0 (`types-fixture.log`, `lint-fixture.log`). The same reviewers' separately preserved second follow-ups and a complete root rerun including the actual cache phase follow below once completed.

Fixture commit `ac3737fd72a04ba9aa5b531ab2ae39509cde18e5` was clean and reviewed by both original agents using actual tools. Their separately preserved [second Standards confirmation](reviews/t17-standards-followup2.md) and [second Spec confirmation](reviews/t17-spec-followup2.md) retain every original obligation and report zero outstanding/new findings. They confirm that all existing assertions and strict read-only pin boundaries remain intact and production source still matches `32c4637`. Earlier originals and first follow-ups remain verbatim and unchanged. The complete root rerun and actual cache phase remain pending.

### Complete gate attempt 2 and bounded handoff

The actual root `pnpm test` at clean `e58b78f4a3c5f5b46dd5d248e81ff90ff16890c4` passed the entire command with exit 0. Its 368/368 runtime cases passed in 32.9 minutes, including all 27 catalog cases and all three corrected legacy journeys. Turbo reported 6/6 successful tasks, four cached, in 32m53.461s. The same command then actually ran `test:build-cache`: 1/1 test passed, five cold build tasks reported MISS and five fresh frozen-install build tasks reported HIT; both public Owner journeys passed. The cache test took 26788.946916 ms (runner 26841.516375 ms), with zero failures/cancellations/skips/todos.

Session 27341 was consumed through its final exit 0. The wrapper records 2026-10-24 07:39:48.745857–08:13:09.204905 UTC, 2000.459 seconds, in `/tmp/patchbay-t17-full-test-attempt2-result.json`. The complete 70,731-byte log remains `/tmp/patchbay-t17-full-test-attempt2.log`, `sha256:98e7344e73b3033fcb9c0f4a385d842556ddaf9f8f3beeba10ed8770ca4d44b1`. Attempt 1 and all three failure artifacts remain separate; the later pass does not erase them. No tracked edits, other app/test jobs or build-output mutations overlapped either complete gate.

The ordered commits after fixed baseline `978b643cedc3292460588fecaa4da57608803d3d` are:

1. `cc06ec0ade377fd9493b06fdf7a0b7dfb167a990` — implementation checkpoint.
2. `32c46378d715091d69b0cbd9591f458d3c23670a` — reviewed production fixes, original reports and regressions.
3. `e4b474443c5b66907bc5b9e5c068368787132448` — first exact-delta confirmations.
4. `ac3737fd72a04ba9aa5b531ab2ae39509cde18e5` — strict writable fixture projections.
5. `e58b78f4a3c5f5b46dd5d248e81ff90ff16890c4` — separate second confirmations and the passing whole-gate checkpoint.

The final documentation-only evidence commit follows that tested checkpoint. README/delivery/report links, evidence content and whitespace were checked; source/test trees remain identical to the passing gate. `/tmp/patchbay-t17-process-audit.json` records the path-qualified `ps` command and `lsof` working-directory audit, excluding the auditor and ancestors: zero remaining owned processes. The first audit examined 143 runtime candidates at 08:14:04 UTC; both gate sessions (23813 exit 1, 27341 exit 0) were consumed. No owned runtime, test, build, browser or temporary cache job remains.

This worker hands the clean committed slice back to the existing root orchestrator. Root retains integration, push, exact-package and retained-installation verification, issue/parent state, archive and next selection. Existing-Connection apply stays in #27; bundled real Provider recipes stay in T19–T21. This is the bounded T17 implementation outcome, not completion of the full v1 graph.

No provider publication, actual provider account/consent, real client matrix, platform/cloud lifecycle or Owner acceptance is claimed; those retain their published issues.
