# T9 — Revoke one Client Authorization

Issue [#18](https://github.com/christianalares/patchbay/issues/18), under current
[spec #1](https://github.com/christianalares/patchbay/issues/1),
[D2](owner-access-contract.md), [D3](consumer-oauth-contract.md),
[D4](tool-policy-contract.md), [D5](upstream-profiles-contract.md), and ADRs
[0014](../adr/0014-group-bound-consumer-oauth.md),
[0015](../adr/0015-tool-discovery-and-live-dispatch-policy.md).

Fixed baseline `3b7f4bd36350e9f43856e917f159c83e65938dfd`; assigned isolated
checkout `/Users/christian/.codex/worktrees/t9-revoke-authorization/patchbay`.
Actual zsh/cwd, clean exact baseline, writable checkout and `/tmp`, Node 24.21.0
and pnpm 12.6.0 were verified before changes. Effective full access/approval never;
no permission escalation. Read live parent/selected bodies/comments/readiness,
native blocker #16 (closed), the repository guides, implementation handoff,
relevant contracts/ADRs/interview outcomes and T4–T8 delivery records. Used the
required implement, TDD and code-review skills. Root owns integration, tracker,
PR, packaging and cleanup; this worker owns its bounded source commits.

## Delivered boundary

The Access Group inspector lists independent authorizations and opens a registered
confirmation for one exact authorization/group pair. It shows the full grant and
client IDs, treats the client label as unverified, explains continuing enrollment
authority and already dispatched work, and retains the selection/error after a
failed submission. Only confirmed success closes the alert and invalidates the
registered authorization query.

Authenticated local-online profiles and explicit remote targets use
`access-group revoke-authorization --id GROUP_ID --authorization-id AUTHORIZATION_ID`.
The shared Hono endpoint is
`DELETE /api/management/v1/access-groups/:id/authorizations/:authorizationId`;
it needs JSON Content-Type and ordinary D2 authentication/mutation protections,
with no request body required. The successful receipt is metadata only:
`{revoked:true,accessGroupId,authorizationId}`. Listing keeps the existing
active/inactive status contract. Malformed identifiers fail safely; missing or
foreign pairs return `CLIENT_AUTHORIZATION_UNAVAILABLE` with refresh guidance.
Repeating an exact matching revocation is idempotent.

Thin Hono and Start adapters call one shared, authoritative Owner operation and
browser-safe input contract. The service enters the existing consumer coordinator,
rechecks durable Owner authority, validates the exact group/grant binding and
commits through the existing tombstone/family revocation transaction. It does not
revoke a registration, group proof, Connection or sibling authorization. Existing
protocol reads/writes and final outbound gates enforce the tombstone; no new stale
authority cache or alternative dispatch gate was added. Authorization tombstones
remain retained through their deadlines. No transaction/coordinator spans upstream
network work or browser consent. Dispatch-first work may finish once; revoke-first
prevents subsequent issuance or handoff, including previously authenticated work.

Group reset remains #19, Activity UI/retention acceptance #20 and the consumer CLI
#21. Provider/client/platform and Owner acceptance remain their separate issues.

## Public TDD and verification

The seam is a built running installation with temporary durable state, actual
OAuth/browser consent and callback listener, public management/MCP/CLI operations,
and controlled HTTP upstreams. Fixtures count invocations/side effects separately
from discovery and record the exact Connection credential marker. The final-DNS
fixture preloads only the external Node DNS boundary. There are no private-row
assertions, internal service mocks, permanent text tests or production test hooks.

Genuine vertical RED → minimal GREEN logs are under `/tmp/patchbay-t9-`:

- `red-owner.log` → `green-owner.log`: absent Owner revoke route returned 404;
  shared revocation rejects the old access/refresh credentials and preserves an
  independent client (1/1, 4.8s).
- `red-cli-command.log` → `green-cli.log`: absent command/flag failed; selected
  same-client authorization is revoked through the established authenticated
  transport, with safe output/list parity and sibling continuation (1/1, 7.7s).
- `red-dashboard.log` → `green-dashboard.log`: absent revoke action; hydrated
  exact-grant confirmation, stopped-server failure retention, restart retry,
  inactive list state and sibling continuation pass (1/1, 7.8s).

Supplemental public cases cover pending codes; original, consumed, current and
twice-rotated credentials; same-client independent profiles; remembered-proof
explicit re-enrollment after restart; unrelated groups; Owner recovery and
Management Credential revocation; anonymous/consumer/enrollment authority denial;
malformed/unknown/foreign pairs and browser CSRF; actual Start replay/foreign
Origin/bearer denial; local-online and explicit-target CLI revocation/list parity;
held discovery, SDK preparation and final DNS; dispatch-first completion; three
iterations each of concurrent code issuance/refresh versus revoke; and partially
sent token bodies completed only after revocation. Safe metadata, errors, CLI
output and runtime logs are checked against secret/argument/result canaries.

The first expanded matrix (`matrix1.log`) passed 7/8; the denial harness omitted
D2's required JSON Content-Type, so it correctly received 403 before its expected
authentication failure. The corrected denial passed 1/1 (`green-denial.log`,
4.1s). `matrix2.log` retains that same harness failure alongside three passing
final-DNS/concurrent-issuance cases. `matrix3.log` passed 13/14 in 1.1m; its last
case incorrectly used DELETE for the existing Management Credential revoke API.
Using its existing POST `/credentials/:id/revoke` passed the focused recovery and
other-group case (7.6s). `matrix-corrections.log` also preserves an assertion that
expected uppercase serialized `FORBIDDEN` where Start correctly returned HTTP403
plain `Forbidden`; the assertion now checks status and safe denial. These were
harness corrections, not production authorization relaxations.

Earlier setup failures are retained in `red-owner-focused.log` (strict public
wrapper fields), `red-owner-route.log` (missing-route HTML parsed as JSON),
`red-cli.log` (environment token combined with a saved profile), and
`types-owner.log` (possibly absent listed test authorization). An initial command
with a literal `--` accidentally selected the whole suite and was interrupted;
its output was superseded by the corrected RED log, and it is not counted as a
full run. `lint-pre-review.log` records a formatter error fixed before the passing
`lint-pre-review2.log`; pre-existing informational/warning diagnostics remain.

Some early focused runs overlapped typecheck's Turbo dependency builds/restores.
Their results are supplementary, not the final source gate. The clean sequential
build → typecheck → lint → complete revocation matrix and final root gate below
supersede them; no test overlaps a build-output mutation in those final checks.

Frozen installation passed. Initial build restored all five Turbo tasks from
cache; later affected builds executed. The sequential checkpoint build passed
(5 tasks, 4 cached, 185ms), followed by typecheck (9 tasks, 8 cached, 376ms), lint
(5 tasks, 4 cached, 136ms) and **all 14 public revocation cases in 1.1m**
(`build-checkpoint.log`, `types-checkpoint-final.log`, `lint-checkpoint-final.log`,
`matrix-checkpoint.log`). Content/fence/newline checks and all 30 local references
in README/this record passed; `git diff --check` passed. Independent reviews and the required final root
`pnpm test`, including its cold/fresh-install restored-build regression, are
recorded below after completion; earlier focused evidence does not establish
that final gate.

## Developer visual QA and limits

Selected [desktop authorizations](artifacts/t9-authorizations-desktop.png) and
[mobile confirmation](artifacts/t9-revoke-mobile.png) were deliberately retained
from ignored Playwright `testInfo.outputPath` output and both inspected. Hydrated
screens show independent grants sharing one client ID, full wrapping identifiers,
unverified labels, clear effects and reachable confirmation/cancel controls.
Routine runs do not rewrite tracked screenshots. This is developer QA, not #40
Owner acceptance.

The concurrent protocol tests sample valid serialized outcomes; they do not
inject a crash at every database/library write. Held discovery/SDK/final-DNS and
request-body cases give deterministic revoke-before-later-work evidence. Existing
T6/T7/T8 tests retain crash/expiry/protocol/capacity/bounded-execution coverage.
Controlled clients and fixtures do not prove real-provider or named-client
interoperability, public hosting, native lifecycle or human acceptance.

## Independent reviews and fixes

Clean implementation checkpoint `1a2eb9b0b5e7a928e637bd6a37bf320ed53888d3`
contains the nonempty 18-file comparison from the fixed baseline and one issue
commit. Exactly two fresh actual-tool read-only agents reviewed it in parallel;
Standards received the complete source inventory and all twelve labeled Fowler
heuristics, repository overrides and tooling exclusions. Spec independently read
the live issue/parent/native blocker and relevant contracts. No tracked edits
were made until both original reports returned. Preserve the original axes
separately:

- [Original Standards report](t9-review-standards-original.md): one documented
  readability finding, affecting two multiline test callbacks.
- [Original Spec report](t9-review-spec-original.md): one P2 contract finding,
  consumed credential artifacts were removed by the inherited revocation helper
  before their original expiry. No other missing/wrong behavior or scope creep
  was found.

Both callbacks now use explicit blocks/returns. Family revocation now deletes
unconsumed or already-expired protocol records while retaining still-unexpired
consumed records and their unchanged deadlines. The authorization tombstone and
durable binding checks deny all those retained credentials; Grant removal and
unconsumed descendants remain revoked. Existing expiry cleanup removes retained
artifacts after expiry. This also applies consistently to the existing protocol
revocation/replay paths through the shared helper.

No artificial public RED is claimed for private artifact retention, which is
not externally distinguishable once the tombstone denies access. No private-row
test or trivial source-text test was added. Source review checks that retention
predicate; the existing meaningful public lineage, replay, sibling and expiry
cases verify that preserved artifacts cannot regain authority. Verification of
both affected public files and exact-delta same-axis follow-ups follow below.

The fix is committed as `eb571ad6f710effd790e4f92022bdf1094aecdb0`. Both same-axis
actual-tool follow-ups independently verified that clean pinned HEAD and the
complete five-file delta from the original checkpoint while retaining all
original review obligations. [Standards follow-up](t9-review-standards-followup.md)
and [Spec follow-up](t9-review-spec-followup.md) are preserved verbatim: **zero
outstanding findings on each axis**. They performed no builds/tests/output
mutations and distinguish their source review from this worker's runtime checks.

The affected post-fix public run passed **45/45 in 3.9m**
(`review-tests.log`): all 14 revocation cases and all 31 existing consumer-OAuth
cases, including replay/expiry, abrupt process loss, queue/body bounds,
registration cleanup, restart/recovery and credential custody. It followed
sequential passing build (5 tasks, 2 cached, 3.357s), typecheck (9 tasks, 6 cached,
1.481s), and lint (5 tasks, 3 cached, 152ms), recorded in `review-build.log`,
`review-types.log`, and `review-lint.log`. No build-output mutation overlapped
these tests. Reviewed application/test source remains exactly `eb571ad`; later
report/evidence commits change documentation only.

## Final whole-repository gate

On clean `82c7de14e4107ab6b9269e35c657cc60828ad7e2`, with application, test and
release inputs identical to reviewed `eb571ad6f710effd790e4f92022bdf1094aecdb0`,
the complete root **`pnpm test` passed, exit 0**. All **199/199 public runtime
cases passed in 17.3m**: the 185 existing cases plus 14 T9 cases, with no failures,
skips or interruptions. Turbo reported six successful tasks, five prerequisite
build cache hits and the actually executed test task (17m20.539s).

The same command then passed **`test:build-cache`, 1/1 in 27.95s**: all five
build tasks reported MISS for the cold build, its public Owner journey passed,
all five reported HIT after a fresh frozen installation, and that restored-build
public Owner journey passed. No failed, cancelled or skipped cache cases. Total
root command elapsed **1068.65 seconds**. Exact output is
`/tmp/patchbay-t9-final-test.log`.

Final prerequisites ran sequentially before that gate:

- `pnpm install --frozen-lockfile`: passed, 61ms (0.08s command elapsed).
- `pnpm build`: passed, all five tasks restored from cache (0.13s elapsed).
- `pnpm typecheck`: passed, all nine tasks restored from cache (0.09s elapsed).
- `pnpm lint`: passed, root Biome plus all five cached package tasks (0.27s
  elapsed); existing nonfatal warning/informational diagnostics remain.

Their exact logs are `/tmp/patchbay-t9-final-{install,build,types,lint}.log`.
No tests overlapped build-output mutations during final sequential verification,
and no application/test/release input changed after the reviewed fix. Final
documentation records these results without implying packaged integration or
real-provider/client/platform/Owner acceptance; those remain with the root and
their published gates.

Ordered commits before this final evidence append:

1. `1a2eb9b0b5e7a928e637bd6a37bf320ed53888d3` — implementation checkpoint.
2. `eb571ad6f710effd790e4f92022bdf1094aecdb0` — both review fixes and original
   reports.
3. `82c7de14e4107ab6b9269e35c657cc60828ad7e2` — clear follow-ups and affected
   runtime verification, documentation only.

The selected tracked screenshots retain the inspected hashes: desktop
`42422b6b162393bad7f841ec212837dc397eff6588c0589b3a7f55e5e3674bd1`, mobile
`82e16f46c4e8698d54848ea80f7ef5e222935e5e22afb7a2c3996666a3550dac`.
Routine full-suite screenshots remained ignored and did not rewrite either
selected artifact. Root independently inspected those same pixels; this is
developer QA, not Owner acceptance.

Final content checks passed for all six changed Markdown files and 41 local
file/line targets, balanced fences and final newlines; `git diff --check` passed.
The tested source tree IDs remain `apps:4c53e5aabf4a57da789cee6ac0296666c9dc25a0`
and `packages:4343c5daa381d1f6d69390c662a5f4bcaa6e6060`. The complete final test
log SHA-256 is
`9b3ed2dcab3f5432d2658aa40189de10b0952a786dcc2315ef02b5ce51932195`.
No checkout-owned Node/pnpm/Playwright processes remained after verification.
This final evidence update changes only this delivery record.

## Root integration verification

Root integrated the four worker commits as `fa36bcf` / `1a322e7` / `7b5d175` / `55cd3b1` on `codex/v1-integration`. Before root evidence edits, the complete comparison with worker-final `02c9d8bdc6d345891bd5fdba0113ae3f1ee38346` differed only in the existing orchestration ledger. Application/test trees match the reviewed and fully tested source exactly: `apps` is `4c53e5aabf4a57da789cee6ac0296666c9dc25a0`; `packages` is `4343c5daa381d1f6d69390c662a5f4bcaa6e6060`. Root independently checked the complete test-log SHA-256 `9b3ed2dcab3f5432d2658aa40189de10b0952a786dcc2315ef02b5ce51932195` and read both original and both follow-up reports. Source inspection confirms the consumed-record retention predicate; public tests verify the resulting authority/replay/sibling behavior without private-row assertions.

Root frozen installation passed in 47ms without downloads. Build passed with all five tasks cached (95ms), typecheck with all nine cached (57ms), and package lint with all five cached (12ms). Fresh root Biome checked 186 files in 80ms, with one nonfatal warning and one informational suggestion. Content/newline/fence checks and 73 local-target checks passed for README, all T9 records and the ledger before this append. Root inspected the exact selected desktop/mobile images; final hashes match those above. Unedited review reports retain their original worker checkout/line locations after archival.

`pnpm release` assembled the macOS arm64 archive successfully (`/tmp/patchbay-t9-release.log`). The exact retained copy is `release/evidence/t9-eb571ad/patchbay-0.1.0-darwin-arm64.tar.gz`: **260,359,927 bytes**, SHA-256 **`f84623809a93fc2bf63169a46d02369a6dbb7a9bb69d74c47bc171b55308c2f0`**. Source and retained-copy sizes/hashes match. The launcher uses installed Node.js; verification ran Node 24.21.0 and pnpm 12.6.0, without claiming a bundled Node runtime.

The exact extracted package passed **14/14 public revocation cases in 1.2m**, exit 0 (`/tmp/patchbay-t9-packaged-tests.log`). This includes Owner API/CLI/dashboard, exact group/grant targeting, same-client-ID siblings, pending codes and rotated refresh lineage, browser proof/re-enrollment, held discovery/SDK/final DNS, dispatch-first completion, concurrent issuance/refresh, held request bodies, Management Credential revocation and Owner recovery. All **1,241 symbolic links** resolved within the extracted release. The existing `PATCHBAY_TEST_CLI` seam selected the extracted CLI; private extraction cleanup completed.

The independent **old-T8-to-final-T9 launcher/public-browser upgrade passed**, exit 0 (`/tmp/patchbay-t9-upgrade-complete.log`). The retained T8 archive was independently rechecked: 260,066,525 bytes, SHA-256 `92215e8cafad83e5af31d23cd647d48b3fc0ade87c7bfcdbc108631a3299ec51`. Before upgrade, two separately credentialed same-provider Connections and two groups existed; real browser/callback consent created three authorizations, including two sharing the same client ID and group. All existing access tokens initialized and refresh families rotated after upgrade. Known old tool IDs described before new search or Owner probe, and existing live Selected policy still denied before exact current-definition approval.

The upgraded Owner listing identified the two grants by distinct IDs/creation times. Revoking the first through the public Owner endpoint rejected its original and current access/refresh credentials, while the same-client-ID sibling continued initializing, refreshing and invoking. The other group's exact credential routing remained intact. Live grant removal denied the still-authorized sibling without invocation; restart and local Owner recovery preserved both the original revocation and intended sibling/other-group authority. Old Owner authority and consumer management access failed. The fixture observed exactly **six intended invocations**, no denied invocation, no Owner cookies and no foreign credentials. Private installation/browser state was removed after success. No external clock adjustment or product change was needed.

Root integration, package checks and retained-release upgrade evidence complete #18's bounded implementation. #19 group reset, #20 Activity views/retention, #21 consumer CLI and actual provider/client/platform/Owner acceptance retain their own issues. This remains draft integration delivery; main merge and public release are separate.
