# T11 — Inspect metadata-only Activity with retention

Issue [#20](https://github.com/christianalares/patchbay/issues/20), under current
[spec #1](https://github.com/christianalares/patchbay/issues/1),
[D2](owner-access-contract.md), [D3](consumer-oauth-contract.md),
[D4](tool-policy-contract.md), [D5](upstream-profiles-contract.md) and
[ADR 0006](../adr/0006-client-controlled-interactive-confirmations.md).
ADR 0006's second paragraph explicitly establishes 30-day metadata-only Activity;
D4's reference is valid and is preserved.

Fixed baseline `d35c81c16491c45ae89477b71b142a8404857b64`; isolated managed checkout
`/Users/christian/.codex/worktrees/t11-activity/patchbay`. Actual zsh/cwd, clean exact
SHA, writable checkout, pnpm 12.6.0 and gh were verified before changes. Effective
full access/approval never, with no escalation. Read live parent/selected issue
bodies/comments, the sole closed native blocker #16, repository guides/contracts,
relevant ADRs and T4–T10 delivery records. Used the required implementation, TDD
and two-axis code-review skills. Root owns integration, push, PR/tracker, release
assembly, archive and next selection; this worker owns only this issue's commits.

## Delivered boundary

Shared Owner-only services validate bounded Activity filters and authenticated
keyset cursors. Thin Hono/Start adapters and the existing Management Credential
CLI transport use the same operation. Dashboard Query/server-function registries,
a dedicated TanStack filter form and existing generated Base UI/Mira primitives
provide the Owner page. It keeps edited fields and useful stale content through
ordinary failed refreshes, while lost Owner authority clears protected content.
No new UI primitive was needed. CLI supports readable and strict structured output,
private profiles and explicit remote targets; display labels are JSON-escaped in
terminal output.

Time, group/Client Authorization IDs, Connection/tool IDs, safe outcome/code,
duration, correlation ID and uncertainty form the original strict storage
allowlist. Four nullable call-time labels extend it, resolved through current
consumer authority and the same permission check; unavailable/guessed targets
receive no catalog label. Labels survive rename/deletion. Existing rows migrate
with null labels and stable IDs; no historical identity is invented. Consumers,
Enrollment Passwords and absent/stale Owner authority cannot query history.

The service returns at most 100 rows (default 50), newest first by time and ID.
Exact identity/outcome/correlation and inclusive UTC ISO time filters are shared
across entry points. Cursors bind parsed filters/page size, installation key/ID,
Owner ID/generation and authority epoch; each request rechecks live authority.
Keyset traversal avoids duplicate rows when times tie and does not promise a
concurrent-call snapshot. Unknown/duplicate/malformed filters and tampered or
mismatched cursors fail safely without echoing inputs.

Retention is exactly 30 × 24 hours from call start, expired at `startedAt <= now −
30 days`. Startup, call completion, authenticated reads and a 60-second background
sweep delete expired metadata. Reads additionally exclude expired timestamps;
a quiet installation needs no new invocation. Failed background cleanup logs only
a fixed safe category/message. This is logical row retention, not filesystem
secure erasure or operator-backup deletion.

T7's safe outcomes remain distinct: success, denied, intentional tool-error,
provider-error, cancelled, timed-out and unknown-after-dispatch. Dispatched
uncertainty and non-secret error correlation survive into history. No automatic
retry, execution recall or durable exactly-once journal is added. Unauthenticated
MCP requests have no invented group/client attribution. Search/describe content,
arguments, results, errors, cancellation reason strings and credential/header
payloads are absent from the record constructor and schema. No diagnostic export
or private-row test seam was introduced.

## Public RED → GREEN evidence

All behavior checks use a built running installation, temporary durable state,
actual OAuth browser consent/callbacks, public management/MCP/CLI/browser operations
and controlled HTTP upstreams. Assertions observe public responses and actual
fixture invocations, never Patchbay database rows or internal collaborators.

Genuine vertical logs under `/tmp/patchbay-t11-`:

- `red1.log` → `green1.log`: missing Activity GET returned 404; one actual permitted
  OAuth invocation became visible with required metadata (1/1, 3.9s).
- `red2.log` → `green2.log`: call-time labels were absent; snapshots survived target
  deletion and guessed tool IDs received no labels (2/2, 7.4s).
- `red3.log` → `green3.log`: both rows survived the exact 30-day boundary; the older
  now expires at that instant, a one-millisecond-newer row survives restart then
  expires without another call (1/1, 6.2s).
- `red4.log` → `green4.log`: `limit=1` returned three rows; bounded filters and signed
  keyset traversal now reject malformed/duplicate/mismatched queries (4/4, 17.6s).
- `red5.log` → `green5.log`: equivalent `.1Z`/`.100Z` instants returned 400 due to
  lexical comparison; parsed instants accept the exact range (1/1, 4.0s). Root
  identified the source concern; this worker reproduced it publicly before fixing.
- `red6.log` → `green6.log`: absent CLI failed; authenticated filtered metadata and
  safe invalid-input guidance pass (1/1, 5.1s).
- `red7.log` → `green7f.log`: missing Activity navigation; hydrated display,
  correlation filter, failed refresh/input retention, retry and viewport checks
  pass (1/1, 5.0s).

`types3.log` preserves a test-only exact-optional RequestInit error, corrected by
omitting absent signal. `build7.log`/`build7b.log` preserve Zod pipeline/issue type
errors; the form now translates through the shared list validator without broad
casts. `types7c.log` preserves an optional description association prop error,
corrected by omission. `green7d.log` records an exact-text locator that also
contained its child ID; `green7e.log` captured the Owner query instead of Activity.
The final browser harness identifies the actual Activity response by metadata and
checks its escaped label without excluding the adjacent ID. These are honest
intermediate failures, not passing gates or separate feature RED claims.

Supplemental outcome checks passed 2/2 in 8.9s (`outcomes1.log`): intentional tool
error, safe predispatch provider failure, validation denial, predispatch timeout,
modern cancellation before/after dispatch, correlation and uncertainty. Distinct
argument/result/error/header/credential/Owner/consumer canaries are absent from
public history, readable CLI and ordinary runtime logs. Fixture counters prove
only intended invocations and zero replay. Stored-data evidence is source/schema
allowlist inspection; no private-row assertion or forensic secure-erasure claim
is made.

The initial consolidated matrix passed 10/10 in 43.8s (`matrix1.log`), including
private CLI profiles, stale Owner sessions/credentials and Owner-generation cursor
binding. `boundaries2.log` passed the new tied-time pagination and dispatched-timeout
cases, but its added Start-read check expected 403 for bearer authority. The
established browser-only GET boundary correctly returns 401; the harness was
corrected without changing application authority. Final consolidated, independent
review and full root gate results follow after completion.

Clock control extends the existing test-owned external Node Date preload: frozen
instants and subsequent advancement affect real child processes/restarts. There
is no application-only clock hook, private DB manipulation, timer acceleration or
fake permission context. Background deletion is source-reviewed; exact public
exclusion/read/startup behavior is tested. Fixture checks do not establish real
providers/clients, platform/cloud/bot behavior or #40 Owner acceptance.

Primary references checked alongside installed Drizzle 0.45.4, Zod 4.6.7,
TanStack Form 1.33.5/Query 5.104.5/Start APIs and SDK 2.3.1:
[Drizzle select/keyset queries](https://orm.drizzle.team/docs/select) and
[Node 24 crypto](https://nodejs.org/docs/latest-v24.x/api/crypto.html).
The Query documentation fetch timed out; installed public APIs/types and existing
registered Query patterns supplied version-specific evidence. No dependency or
runtime integration was copied from an older reference project.

## Checkpoint checks and visual QA

The complete focused Activity matrix passed **12/12 in 51.1s**
(`/tmp/patchbay-t11-matrix-checkpoint.log`), including actual Start GET replay,
foreign-Origin/absent/bearer/stale-session denial, session-loss protected-content
clearing, dispatched-timeout uncertainty, every outcome and tied-time traversal.
The preceding sequential build passed five tasks/one cache hit (2.898s), typecheck
nine tasks/five cache hits (1.472s), and lint five tasks/one cache hit (183ms).
Logs are `build-checkpoint.log`, `types-checkpoint.log` and `lint-checkpoint.log`.
Existing nonfatal warning/informational diagnostics remain. Frozen installation
passed before the first RED; later final gates distinguish cached evidence.
No test overlapped build/type output mutation.

Selected hydrated [desktop](artifacts/t11-activity-desktop.png) and
[mobile](artifacts/t11-activity-mobile.png) captures were deliberately copied from
ignored Playwright `testInfo.outputPath` output and both actually inspected.
Filters, escaped labels, full wrapping IDs, outcome/duration/correlation and
pagination controls fit without horizontal clipping. SHA-256: desktop
`98db221b8091c4e0a258e6bc3165fb81e6d4984107b701e55bdaf8c0580a6595`, mobile
`a17fcb61c5f9501061119cb46a3fda5ccc79bc90c675420e5f73f839cd363146`.
Routine tests do not rewrite these tracked images. This is developer QA, not
Owner acceptance. Content/newline/fence/local-target and whitespace checks passed.

The clean committed checkpoint and two original independent review reports are
recorded below after both reports return. The full root `pnpm test` including
its existing cold/fresh-install cache regression must follow review/fixes;
focused evidence above does not claim that final gate has passed.

## Independent original reviews and corrections

Clean checkpoint `39c0ac57ae256b2812d0f35930ef6a0e5f21215b` contains the
nonempty 27-file baseline comparison and one issue commit. Exactly two fresh
fork-none actual-tool read-only agents reviewed it in parallel. Standards
received the complete standards inventory and all 12 labelled Fowler heuristics,
repository overrides and tooling exclusions. Spec independently fetched the live
issue/parent/blocker and read ADR 0006 in full. No tracked edits were made until
both originals returned. Their separate originals are preserved verbatim:

- [Standards original](t11-review-standards-original.md): one P2 documented
  startup cleanup breach. Eager Activity pruning could throw after `opened = true`,
  skipping database/lock cleanup before ownership reached the caller. No
  actionable smell finding.
- [Spec original](t11-review-spec-original.md): one P2. The preliminary snapshot
  check allowed known unavailable All-tools targets to receive labels despite
  the documented unavailable-label boundary. No other missing/wrong behavior or
  unasked scope.

The Spec correction first reproduced known unavailable labels publicly
(`review-red-unavailable.log`), then passed after the snapshot required current
availability (`review-green-unavailable.log`, 1/1, 4.3s). Extending the case to a
newly disappeared tool produced a second genuine RED
(`review-red-newly-missing.log`): the initial valid snapshot survived refresh-time
unavailability. `TOOL_UNAVAILABLE` now always drops resolved target labels. The
combined known/newly-missing case passes with zero denied effects and a successful
direct rediscovery without a new search (`review-green-missing.log`, 1/1, 4.2s).
Dispatch preparation's preliminary rediscovery check is unchanged.

For Standards, the complete installation service object is now constructed before
`opened` transfers database/lock ownership. Any eager constructor failure reaches
the existing startup `finally`, closing SQLite and releasing the lock. This cleanup
is source-reviewed: no private service test, private row assertion or artificial
public RED is claimed for an internal resource that process exit would release.
Existing meaningful public startup fault/lock/restart cases verify recoverability.

Sequential review checks passed: build five tasks (see exact log), typecheck nine
tasks/six cache hits (1.501s) and lint five tasks/three cache hits (148ms).
`/tmp/patchbay-t11-review-{format,build,types,lint}.log` retain complete output.
The consolidated post-fix Activity/startup matrix and same-axis exact-delta
follow-ups follow below; the final whole-repository/cache gate is still pending.

The post-fix consolidated public matrix passed **18/18 in 1.3m**
(`/tmp/patchbay-t11-review-matrix.log`): all 13 Activity cases and five existing
startup/migration/port/lock/restart cases. Review build passed five tasks/two cache
hits in 2.773s. These checks ran sequentially, without output mutation during tests.
Original reports and both public RED failures remain intact; no full gate is
inferred from this focused evidence. The committed fix and both same-axis
exact-delta follow-up reports follow below.

The correction is committed as `2d9848ebf4f4a249fa06d5b0139ab1714be51cee`.
Both same-axis actual-tool read-only reviewers checked its clean pinned HEAD and
complete six-file delta while retaining the original obligations. Their separate
verbatim [Standards follow-up](t11-review-standards-followup.md) and
[Spec follow-up](t11-review-spec-followup.md) confirm **zero outstanding/new
findings on either axis**. They performed no tests/builds/output mutations.
Application, test and release inputs remain exactly that reviewed source; this
follow-up record changes documentation only. The complete root `pnpm test`,
including the cold/fresh-install cached-build regression, follows these reviews.

## Final whole-repository gate

On clean `09a09dcb26a7513701d8ec8472b98211638d3194`, with application, test
and release inputs identical to reviewed `2d9848ebf4f4a249fa06d5b0139ab1714be51cee`,
the complete root **`pnpm test` passed, exit 0**. All **234/234 public runtime
cases passed in 20.0m**: the prior 221 plus all 13 Activity cases, with zero
failures, skips or interruptions. Turbo reported six successful tasks, five
prerequisite build cache hits and the actually executed test task (20m0.223s).
The original policy, dispatch, revocation, reset, OAuth, management, Owner,
recovery and installation checks passed alongside Activity, including the real
60-second timeout and all existing controlled-clock/storage-failure cases.

The same command then passed **`test:build-cache`, 1/1 in 26.240s**. All five
build tasks reported **MISS** for the cold build and its public Owner journey
passed; after a fresh frozen installation all five reported **HIT** and the
restored-build public Owner journey passed. Zero cache failures, cancellations
or skips. Total root command elapsed **1226.579842625 seconds**. Exact complete
output is `/tmp/patchbay-t11-final-test.log` (48,263 bytes), SHA-256
`e1d78fc01cade2d0b9e81392bc4fd54b0965c5163ee3f5eb77498af5791c57e4`.

Final prerequisites ran sequentially before that gate:

- `pnpm install --frozen-lockfile`: passed, 0.061s command elapsed; lockfile was
  current, no fresh-install claim for this prerequisite.
- `pnpm build`: passed, all five tasks restored from cache, 0.099s elapsed.
- `pnpm typecheck`: passed, all nine tasks restored from cache, 0.104s elapsed.
- `pnpm lint`: passed, fresh root Biome plus all five cached package tasks,
  0.227s elapsed; existing nonfatal warning/informational diagnostics remain.

Exact logs are `/tmp/patchbay-t11-final-{install,build,types,lint}.log`.
`/tmp/patchbay-t11-final-timing.json` records actual command exits/wall times;
SHA-256 `5adcdce810be0683c4108dd2637cb577e01d81265c635176a55286aaa6850cd4`.
No test overlapped a build/type/cache-output mutation outside its own sequential
prerequisites. No application, test, dependency, migration or release input changed
after reviewed `2d9848e`; this final evidence append changes documentation only.

Tested tree IDs are `apps:274c41ec3fe93d73c10c391b53ecdb2cd00e3ffa` and
`packages:ee1d788f5fe583788553f70058331c9348b169df`. Both match the reviewed
source exactly. Both inspected QA image hashes above still match. A process audit
after the whole command exited found **zero checkout-owned Node/pnpm/Playwright/
Turbo/runtime/cache-test processes**. Complete Markdown/newline/fence/local-target
and baseline/working-tree whitespace checks passed before this evidence commit.
Original RED failures and review findings/fixes remain preserved honestly.

Ordered commits before this final documentation-only append:

1. `39c0ac57ae256b2812d0f35930ef6a0e5f21215b` — metadata-only Activity service,
   bounded public views/CLI/dashboard, retention, public RED/GREEN and QA.
2. `2d9848ebf4f4a249fa06d5b0139ab1714be51cee` — both original review corrections,
   known/newly-unavailable public RED/GREEN, startup ownership and original reports.
3. `09a09dcb26a7513701d8ec8472b98211638d3194` — clear exact-delta follow-up
   reports, documentation only.

The final evidence commit's exact SHA is supplied in the root handoff to avoid a
self-referential ID. Both review axes have zero outstanding findings. Root owns
integration/push/PR/tracker, independent exact-package/T10-upgrade verification,
release preservation, managed archival and the next approved issue. This worker
did not push, publish, close issues, assemble a package or claim provider/client/
platform/cloud/bot/Owner acceptance. This completes only #20's bounded slice;
root continues the whole approved v1 graph.

## Root integration, exact package and retained-T10 upgrade

Root integrated the ordered worker commits on `codex/v1-integration` as
`0e98514`, `9fa1149`, `99a5bb2` and
`b12ad02c3a4edb5bf187cbf81832ee6a32711a75`. The complete worker comparison at
that point differs only in the orchestration ledger: application, test, dependency,
migration, build and release inputs match the reviewed and fully tested source.
The `apps` and `packages` tree IDs match those above. Root read all four separate
verbatim review reports and the complete final gate log/timing evidence.

Root's sequential checks passed: frozen installation (24ms pnpm elapsed, no fresh
download), build five cached tasks (95ms Turbo), typecheck nine cached tasks
(12ms Turbo), and lint with fresh Biome over 195 files (83ms, no fixes) plus five
cached package tasks (11ms Turbo). Existing warning/informational diagnostics remain
nonfatal. Six changed Markdown files and 47 local targets, terminal newlines,
fences and baseline/working-tree whitespace checks passed. Logs are
`/tmp/patchbay-t11-root-{install,build,types,lint}.log`; exact command elapsed times
are in `/tmp/patchbay-t11-root-checks.json`. These cached checks do not replace
the worker's actual 234-case execution and cold/fresh-install regression.

`pnpm release` passed in 77.602s, including five cached build tasks and the normal
production deploy assembly. The exact macOS arm64 archive is separately retained
at `release/evidence/t11-2d9848e/patchbay-0.1.0-darwin-arm64.tar.gz`:
**260,991,394 bytes**, SHA-256
`1545ed77cc53f0576fe42ff590ebb79383c20f5767f5f8574cb2414cc5356549`.
Source and retained copy hashes/bytes match using a host-compatible chunked hash.
The root release log is `/tmp/patchbay-t11-root-release.log`.

All **13/13 public Activity cases passed in 57.1s against that exact extracted
package**, including browser/CLI, known/newly-unavailable labels, strict filters,
tied-time pagination, authority loss, payload canaries, quiet-installation exact
retention, cancellation and dispatched uncertainty. All **1,241 symbolic links**
resolve inside the extraction. Full extraction/check/test/cleanup command elapsed
109.077s; `/tmp/patchbay-t11-root-packaged.log` preserves output. The extracted CLI
path used the existing `PATCHBAY_TEST_CLI` seam; no application hook was added.

The retained T10 archive from the preceding delivery then bootstrapped a real
installation with an Owner, two independently credentialed same-provider
Connections, two groups and three browser-authorized clients, including shared
client ID/group siblings. Its actual success, intentional tool-error and policy
denial seeded legacy history before the server stopped. The final T11 launcher
upgraded the same directory: all three old access/rotating refresh credentials and
old tool identities continued. Public Activity returned those three stable IDs,
outcomes and denied-call correlation, with all four legacy labels null. Bounded
one-row cursors covered them once; exact correlation/outcome filters worked and
request/result/credential canaries were absent from the strict 14-field responses.

New calls have the correct call-time labels. History survived another server
restart and stopped local Owner recovery; stale Owner authority and consumer
bearers could not read it, while replacement Owner login and ordinary consumer
refresh/use continued. Final history contained six rows, including all three
legacy IDs. The controlled upstream observed **exactly five intended calls and
zero denied dispatches**, with no forwarded cookies or foreign Connection
credentials. The complete launcher/public-browser upgrade passed in **117.992s**;
`/tmp/patchbay-t11-root-upgrade.log` and
`/tmp/patchbay-t11-root-public-checks.json` record actual results/timing.
The one-off verifier includes its ESM package marker from the start and needed no
harness correction. It inspected no private database rows and changed no clock.

Root previously actually viewed the hydrated 1280×995 desktop and 390×1697 mobile
captures. Final integrated image hashes still match those recorded above; labels,
full wrapping IDs, safe outcomes and filters remain readable. This developer QA
is separate from #40 Owner acceptance. Both temporary package/upgrade installations
were cleaned after success. A final process audit found zero owned runtime/test
processes. No package/upgrade test overlapped build-output mutation. Exact release,
committed QA/reports and all worker commits are preserved before managed archival.
The remaining approved graph and actual provider/client/platform/cloud/bot/Owner
checks retain their own evidence; this is not a main merge or public release.
