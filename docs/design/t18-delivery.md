# T18 — Review and apply Provider Definition updates

Issue: [#27](https://github.com/christianalares/patchbay/issues/27). Fixed clean starting point: `4075af0941c4fd1a8bb241d8fb6bed6b2386d056`. Work is limited to this issue under the existing v1 orchestrator. Live #1/#27, #26 CLOSED and the D4–D8 contracts were read. Real provider/client/Owner acceptance remains separate.

## Behavior

Owner dashboard and authenticated online/profile CLI share catalog update operations: `update-preview`, `update-prepare`, `update-apply`, `update-cancel`, under `/api/management/v1/catalog/update/{operation}`. Preview identifies the exact Connection record revision, applied and candidate origin/provider/revision/digest/setup, source generation, resolved target/network/protocol/OpenAPI/security/schema/auth/account/guidance/provenance differences and current grants/approvals. Account labels remain unverified. Another origin or local fork requires the same explicit review.

Preparation pins a complete snapshot in an installation-encrypted ten-minute attempt, bound to the initiating Owner session/generation/epoch or individual Management Credential. At most two preparations run, with bounded existing D5 discovery/workers and no invocation. A changed credential-bearing target/account/resource/auth binding requires freshly supplied static material or genuine staged OAuth; the existing grant is never copied to a candidate destination. OAuth reuses the existing protected callback, state/cookie/session checks and staged-grant flow. A normal OAuth confirmation cannot publish a catalog update independently.

Apply revalidates current authority, attempt, candidate/source/trust/staleness, Connection revision/generation and final target DNS outside the existing dispatch coordinator. The coordinator performs the short final synchronous recheck and atomic config/pin/credential/tool invalidation commit. Group grants/modes and blocks are never restored from a preview. Target revision advances for consumed execution changes, preserving tool UUIDs/tombstones while invalidating selections/allows and Owner classification. Pure display/guidance changes advance the record/pin, preserving tool fingerprints. Routine OAuth rotation uses current unchanged-binding material at publication. Old preparations, withdrawn candidates, source-key changes, cancelled sessions, expired attempts and competing applies cannot win with stale state.

Success follows durable commit. A lost response is reconciled through the Connection's public applied digest/revision; a repeat stale apply cannot repeat publication. Safe failures retain the old applied setup and dashboard input. Provider consent/registration can have external effects and are not rolled back.

## Verification record

The approved seam is built server/CLI, temporary durable installations, real Owner/browser/profile management and consumer MCP requests, signed mutable catalogs and separate MCP/OpenAPI/OAuth HTTP fixtures. No private database-row assertions, service mocks or production test hooks were added.

TDD evidence is preserved in `/tmp/patchbay-t18-*.log`:

- First fresh-worktree test hit missing build outputs (harness failure); the initial build resolved this.
- The first static fixture reused revision 1 with changed bytes and correctly hit catalog replay protection (harness failure). Advancing fixture revisions reached the behavioral RED: the missing update-preview route returned HTML. `red1b.log` → `green1.log` (1 pass, 6.6 seconds).
- OAuth RED rejected the missing candidate setup input; `red2.log` → `green2.log` (2 passes, 13.7 seconds).
- Dashboard RED could not find the missing review action. A subsequent run caught duplicate error presentation; the form now owns that feedback. The hydrated failed-input journey passed in `focused4.log`.
- `focused4.log`: 10/11 pass; the sole failure was a fixture PATCH including inspect-only fields. Corrected the fixture without loosening production validation.
- `focused5.log`: 18/19 pass in 2.1 minutes. The apply-first final-DNS case failed its exact error-category assertion (`TOOL_UNAVAILABLE` versus the incorrectly expected fingerprint-specific category), before either zero-invocation assertion ran. Those assertions were unreached in this failed run. The expectation was corrected to the exact `TOOL_UNAVAILABLE` category, without weakening either zero-invocation assertion. Both failures remain in their original logs.
- `red-guidance-metadata.log` then genuinely failed both newly added assertions: applied OAuth prompts retained old guidance, and an OpenAPI `info` title-only change was marked as execution. The fixes overlay the newly applied pin's guidance and compare bounded worker-produced consumed manifests at the same target revision.
- `focused6.log`: all 19 cases pass in 2.2 minutes, including both final native handoff race orders and the actual apply-first zero-old/zero-new invocation assertions. This run predates only explicit authority pass-through/readable selector text and quota-count/input-error tightening.
- Frozen install (`install.log`), typecheck (`type12.log`, 9/9), lint (`lint1.log`, 5/5) and build (`build7.log`, 5/5) pass. Checkpoint smoke `checkpoint-focused.log` passes static/browser, OAuth and OpenAPI cases (3/3, 24.4 seconds) after the authority/selector changes. The final quota-count/input-error tightening passes `type13.log` (9/9) and `checkpoint-smoke.log` (1/1, 7.6 seconds).
- Original independent reviews at `abcbec25` are preserved verbatim in [Standards](reviews/t18-standards-original.md) and [Spec](reviews/t18-spec-original.md). Spec reported no findings. Standards reported three documented-rule violations (multiline arrows, unnamed awaited results and candidate field error association) and one possible duplicated encryption calculation; all received targeted fixes.
- A further public held-refresh regression genuinely failed (`red-auth-transition.log`): switching OAuth to a fresh static credential left the old OAuth refresh-pending flag, so the newly published static setup returned `CONNECTION_REAUTH_REQUIRED`. Publication now clears obsolete OAuth binding/pending state for non-OAuth credentials. `green-auth-transition.log` passes (1 case, 10.0 seconds), proving a useful call with the fresh static credential after the old refresh finishes.
- Review-fix typecheck/lint/build pass (`type-review2.log`, 9/9; `lint-review2.log`, 5/5; `build-review2.log`, 5/5). `focused-review2.log` passes 18/19 in 2.4 minutes; a test style refactor incorrectly moved a file read outside its polling callback, so the apply-first check timed out on a stale counter before publication. The read was restored inside the explicit callback; that failed log is retained.
- `dispatch-review3.log` passes both final handoff orders (2/2, 18.3 seconds) after restoring the polling callback; the exact apply-first unavailable category and both zero-invocation assertions pass. The first [Standards follow-up](reviews/t18-standards-followup.md) closes the original three hard-rule findings and encryption duplication; it adds one naming judgment for test inspection/probe results. Those names now identify the actual management operation or consumer call. The first [Spec follow-up](reviews/t18-spec-followup.md) reports no findings. Affected public cases pass (`names-focused4.log`, 2/2, 15.4 seconds). Final [Standards](reviews/t18-standards-followup2.md) and [Spec](reviews/t18-spec-followup2.md) follow-ups at `1c4bf22` have no outstanding findings. Naming-only CLI typecheck and final lint pass (`names-type4.log`, `lint-final.log`). The final full/cache gate passes as recorded below.

## Final source and gate

Ordered commits after the fixed baseline:

1. `abcbec25d220200f4b9f09ce361dbd30c93425f6` — implementation and public tests.
2. `91171332761cd155adbbc6091caf66c2452d257d` — review fixes and held-refresh auth-transition regression; final production source.
3. `1c4bf226587be502c6a3ca52a682751ba1534f99` — test names only; final reviewed runtime/test inputs.
4. `dea26b7c44a9d789ca500248ceae720ea7e05947` — preserved final reports; clean source for the full gate.

One complete root `pnpm test` exited 0 at that clean source (`/tmp/patchbay-t18-final-full.log`): all 387 public installation tests passed in 35.1 minutes, including all 19 new update cases. Turbo reported 6/6 successful tasks, 4 cached, in 35m7.359s. The subsequent actual cold/fresh-install regression passed 1/1 in 27.2 seconds: five build tasks reported MISS, the cold-build Owner journey passed, dependencies and build outputs were removed, a fresh frozen install restored all five build tasks as HIT, and the cached-build Owner journey passed. The entire command was awaited; no other build/output mutation overlapped it.

Final source checks pass: frozen install; typecheck 9/9 (`type-review3.log`); lint 5/5 (`lint-final.log`); build 5/5 (`build-review2.log`, with the final ARIA-only server input rebuilt during `type-review3.log`); and the naming-only CLI typecheck (`names-type4.log`). Existing optional-chain lint warning and two consumer-test informational notices remain unchanged.

Final process audit used the corrected ordinary-space executable matcher, `ps` command paths and `lsof` cwd after every job exited. `/tmp/patchbay-t18-worker-process-audit.json` and `process-audit.log` record 115 candidates checked and zero owned runtime/build/test processes remaining. Nine persistent exact Codex CUA tool executables and two pre-existing VS Code language services were classified separately and left running. No process was killed. Final delivery/review content links and `git diff --check` pass. Only delivery evidence changed after the passing full gate, so no duplicate full suite was run.

## Developer visual QA

Hydrated screenshots selected at `abcbec25` are from the test's `testInfo.outputPath` outputs: [desktop](qa/t18/provider-update-desktop.png), [mobile form](qa/t18/provider-update-mobile.png), and [mobile errors/actions](qa/t18/provider-update-mobile-actions.png). Actual inspection caught a raw serialized candidate value; the selector now displays the Provider/revision/setup and origin, with full exact provenance in the review. The committed desktop capture is 1280×720 and shows the top of the scrollable form. Mobile tests use a 390×844 viewport; the two full-page captures are 390×872. The mobile form preserves the masked failed credential; the separately scrolled capture shows errors, part of the diff and footer actions. The raw JSON diff is not fully visible in these captures. This is developer QA, not H5 Owner acceptance.

## Durable writers for D7 follow-up

This inventory identifies existing writers extended by T18; it does not implement backup or restore.

- `connection_update` insertion after preparation, encrypted with installation/purpose/Connection/attempt/authority/revision binding. Expired-row cleanup is opportunistic when a new prepared attempt is recorded; there is no cleanup timer. A failed OAuth setup removes its newly created row.
- `connection_update` deletion removes one attempt on explicit cancel and all attempts for that Connection after successful apply; Connection deletion cascades. Expiry/authority/revision checks make retained stale rows unusable.
- `upstream_oauth_attempt.catalog_update_id` distinguishes candidate consent from ordinary reconnect. Existing start/complete mutate encrypted pending/consumed/staged state. Cancel removes the linked candidate attempt. Starting an OAuth attempt removes expired OAuth rows and replaces that Connection's prior attempt; Connection deletion cascades. A missing or expired linked update also makes a retained candidate OAuth row unusable.
- Combined publication updates one `connection` and `connection_catalog`. Execution changes invalidate that Connection's tool observations/classifications and delete prior OAuth attempts; pure guidance leaves prior attempt rows unusable through their old Connection revision. A changed OAuth candidate also publishes its new encrypted `upstream_oauth_setup`. Existing refresh writes remain independent and their live material is preserved for unchanged bindings. Switching to non-OAuth clears obsolete OAuth binding/refresh-pending state and removes the prior OAuth setup in that publication transaction.
- Owner session and Management Credential authority bindings are read and rechecked, with no new consumer authority or catalog ingestion path.

## Limits

Controlled fixture success is not real account eligibility, provider consent, client interoperability, cloud reachability, publication or Owner acceptance. Comprehensive packaged/retained-installation catalog/provider milestone coverage is batched by the root under the accepted verification cadence; this slice targets its schema/credential/publication risks through public restart and real file-size-limit tests.


## Root integration outcome

Root integrated the five ordered worker commits through `aa0044be57e81f3d8a7f2c75d04024e33e11723d` as `0bbcdffa16302ab3f94464508b357c054aa65e6a`. Exact comparison confirms identical application, test, package, dependency, configuration and release inputs to reviewed `1c4bf226587be502c6a3ca52a682751ba1534f99`; only the root orchestration ledger differs. Production remains the reviewed `9117133` tree. All six reports were read verbatim and their earlier findings remain preserved.

Root passed frozen installation, build 5/5 cached tasks, typecheck 9/9 (8 cached), lint 5/5 cached tasks with existing notices, and the public static/browser update journey 1/1 in 8.0 seconds. The serial driver exited 0 (`/tmp/patchbay-t18-root-final-checks.json`); no second complete suite was run. The complete worker log is 73,996 bytes, SHA-256 `979a40463bfe418d64d32ccec72af45bc4aa118da1f4f757f91e2c2440992be7`. Its actual cache test took 27170.998 ms (runner 27222.675541 ms), with five MISS then five HIT and zero failures/cancellations/skips/todos.

Root actually viewed all three tracked images at `abcbec25` and rechecked their unchanged hashes at the reviewed source: desktop 67,001 bytes (`sha256:1e7723364cd891fd26e22ce39e16e0aaba5f7d57310fa90c57cdd24e385cd3bb`), mobile form 48,250 bytes (`sha256:7808d4e34b6a9d3a31c7152467e77afd89a98dd12469cc92d93e9752a67c2336`), mobile actions 62,303 bytes (`sha256:77fbdcdc043f46360b8380699fc1bab5e3003210ab398ccda314ee47a159d94a`). The viewport/capture and partial-diff coverage limits above remain in force. Root's corrected process audit at 09:53:27 UTC checked 115 candidates and found zero owned jobs, separately retaining nine Codex tool runtimes and two editor services.

No new archive, extracted-package run or retained-installation upgrade was performed for T18. Its changed credential/schema/publication risks have the public held-refresh, final-handoff, restart and real file-size-failure evidence above; comprehensive package/upgrade coverage remains deferred to the catalog/Provider milestone under the accepted workflow. Actual account/consent/client/platform/Owner acceptance retains its own issues. Root proceeds with tracker closure, managed checkout archival and the next eligible Provider slice; parent #1 remains open.
