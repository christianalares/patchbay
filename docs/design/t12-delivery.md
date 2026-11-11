# T12 — Use the CLI as a consumer and continue unattended

Issue [#21](https://github.com/christianalares/patchbay/issues/21), under current
[spec #1](https://github.com/christianalares/patchbay/issues/1),
[D3](consumer-oauth-contract.md), [D4](tool-policy-contract.md),
[D5](upstream-profiles-contract.md), and ADRs
[0014](../adr/0014-group-bound-consumer-oauth.md),
[0015](../adr/0015-tool-discovery-and-live-dispatch-policy.md),
[0016](../adr/0016-bounded-upstream-profiles-and-connection-credentials.md).

Fixed baseline `0c968c411171833e0f53c165637d0b7229cb588c`; assigned managed checkout
`/Users/christian/.codex/worktrees/t12-consumer-cli/patchbay`. Actual zsh/cwd,
clean exact baseline, writable checkout, Node 24.21.0, pnpm 12.6.0 and gh 2.102.0
were verified before changes. Effective full access/approval never; no escalation.
Read the complete standalone worker handoff, live parent/selected bodies/comments,
sole native blocker #16 (CLOSED), repository guides, implementation handoff,
contracts/ADRs and prior delivery records. Applied the exact local implement,
TDD/workflow/tests/mocking and two-axis code-review skills. Root owns integration,
push, PR/tracker, release/upgrade evidence, archival and next selection. This
worker owns this bounded issue and its ordered source commits.

## Delivered boundary

The optional `consumer` CLI uses the pinned public `@modelcontextprotocol/client`
2.3.1 root exports. Explicit login discovers the real protected resource/issuer,
registers a public native client, generates S256/random state through the SDK,
opens the browser (or prints its URL with `--no-browser`) and completes the real
Enrollment Password/continuing-consent journey. Bots need the same initial
operator consent. The loopback listener validates exact path, Host, issuer,
state, allowed unique parameters and one pending attempt before passing the full
callback query to public `finishAuth`. Codes are used only in that bounded
protocol callback; neither codes nor Enrollment Passwords become ordinary profile
fields or CLI inputs.

Search, describe and call use the same three fixed public MCP wrappers. Exact
Connection/tool IDs and the current fingerprint disambiguate same-provider tools.
Tool arguments enter through bounded stdin JSON; readable content and strict
`--json` preserve useful permitted results. `isError` retains its result with a
nonzero status. Generated errors use safe categories/correlation/uncertainty,
without issuer/provider exception bodies. Local status is metadata only.

Each profile has one exact resource, issuer, installation ID, registration and
Client Authorization. Consumer storage is separate (`~/.patchbay-consumers`),
with owned mode0700 directories and regular mode0600 files, no links, and atomic
sync/rename/sync publication. Owner management profiles and upstream credentials
never supply consumer authority. TLS verification stays on; discovered resource,
issuer and endpoint substitutions fail before credentials leave, and redirects
are refused. HTTP requires explicit loopback development enrollment.

Commands acquire the profile's cross-process lock, load its latest contents,
verify the public installation and exact current metadata, and proactively refresh
within 60 seconds of known expiry. The old tokens are durably removed before one
public `refreshAuthorization` request; replacements are durably saved before use.
The SDK preserves the previous refresh value only when a successful response omits
one. Failed/lost rotation cannot replay old disk credentials. Persistence failure
retains the lock when needed; lock cleanup errors do not mask the original
uncertainty. A crashed-process lock requires deliberate operator inspection and
cleanup, followed by logout/login when refresh was uncertain. Ordinary restart
and Owner recovery preserve consumer authority; restore/changed issuer do not.

Live MCP transports receive only the prepared token through minimal `AuthProvider`
with no `onUnauthorized`; explicit current public `toolDefinition` prevents
header-mismatch replay. Reconnection/step-up/automatic interactions are disabled.
No tool command opens consent, unions scopes, or automatically repeats a call.
The client reports possible execution after response loss or auth failure after
handoff. Logout uses the validated discovered RFC7009 endpoint with client
authentication and erases local custody; offline/unknown revocation is explicit.

The installed SDK's `auth()` can warn with issuer-supplied descriptions and retry
OAuth errors, including the code leg. A bounded fetch boundary rejects token
errors before SDK parsing, preventing both that log path and credential replay.
Only public SDK APIs are imported. Official
[OAuth guidance](https://ts.sdk.modelcontextprotocol.io/v2/clients/oauth),
[migration guidance](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/migration/upgrade-to-v2.md)
and the installed2.3.1 types/runtime were checked. Current online documentation
mentions `scopeForRefresh`; the installed public interface has no such method,
so the implementation uses the actual installed API and sends resource without
scope during refresh.

## Public RED → GREEN evidence

Every behavioral check uses the built CLI subprocess, running installation,
temporary durable state, actual browser consent/loopback callback, public
management/MCP operations and controlled HTTP upstream/gateway fixtures.
Observations are public responses, actual HTTP/credential/invocation counts and
the CLI profile's documented private custody artifacts. No service/SDK mocks,
private database rows, production clocks or application-only hooks are used.
Expiry uses the existing external process Date fixture.

Genuine verticals, with logs under `/tmp/patchbay-t12-`:

- `red-login2.log` → `green-login.log`: absent consumer command returned
  `COMMAND_INVALID`; browser consent then created one private independent profile
  (1/1,4.6s). `red-login.log` is retained as the initial harness JSON-parse failure;
  the corrected assertion records the actual missing command.
- `red-tools.log` → `green-tools.log`: missing search/describe/call command;
  complete permitted exact-Connection journey then passed with one upstream call
  (2/2 including enrollment,10.5s).
- `red-refresh.log` → `green-refresh.log`: expired access required enrollment;
  server+consumer restarts and three concurrent CLI processes then continued with
  exactly one rotating refresh POST, no scope parameter and no new login
  (1/1,9.7s), including a second restart from the replacement.
- `red-exchange-error.log` → `green-exchange-error.log`: issuer error-description
  canary appeared in SDK stderr; bounded token error translation removed it and
  retained a single code exchange (1/1,4.4s).
- `red-logout.log` → `green-logout.log`: missing safe status/logout operation;
  remote revocation/local erasure preserved a sibling authorization (1/1,7.1s).
- `red-uncertainty.log` → `green-uncertainty.log`: a 401 after real dispatch lacked
  possible-execution guidance; corrected failure warns and sends the invocation
  once, without refresh or new consent.
- `red-persistence.log` → `green-persistence-callback.log`: making private storage
  unwritable after the issuer rotated caused lock cleanup to mask uncertainty;
  the corrected path preserves actionable uncertainty and cannot reuse old tokens
  (3/3 including crash/callback cases,15.4s).
- `red-callback-host.log` → `green-callback-host.log`: a foreign Host was accepted
  at the loopback callback; exact Host/origin binding now rejects it before token
  exchange while legitimate enrollment still succeeds (1/1,4.5s).
- `red-parent-link.log` → `green-parent-link.log`: a symlink in a storage ancestor
  allowed a command to send credentials; canonical real-path validation now
  rejects it before any HTTP request (1/1,7.5s). The test installation fixture
  canonicalizes the operating system's temporary-directory alias so it supplies
  actual private paths; no production link exception is introduced.

Supplemental `matrix.log` passed19/19 in1.7m: auth/refresh/restart, online/offline
logout, one invocation after401/403/lost/header-mismatch responses, canary
exclusion, Owner revoke/reset with unaffected other-group access,31-day inactivity
and366-day absolute expiry, resource/issuer/endpoint/installation substitution,
and private profile permissions/links/URL substitution. These additional cases
are coverage, not fabricated pre-implementation REDs. `tls.log` passed1/1 in5.7s:
the CLI rejected an untrusted certificate without reaching the HTTP server and
completed enrollment/search using an explicitly trusted fixture CA. Browser
fixture context ignores its test certificate error; the CLI uses ordinary
certificate validation with `NODE_EXTRA_CA_CERTS`, never a TLS bypass.

The callback case rejects wrong path/state/issuer/resource, duplicate parameters,
foreign Host and consumed replay with zero invalid token posts, then exchanges
the legitimate callback once. A killed consumer with a held rotated response
leaves no old usable disk token; explicit operator lock cleanup still requires
enrollment. The persistence fault is an external chmod after the real issuer
response, not a production storage hook. Original errors/type/format failures
remain in their named logs; no failed gate is claimed as passing.

## Visual QA and acceptance limits

Hydrated actual consent screenshots were captured through `testInfo.outputPath`,
then selected copies were preserved as
[desktop](artifacts/t12-consumer-consent-desktop.png) and
[mobile](artifacts/t12-consumer-consent-mobile.png). Both were visually inspected:
client/callback, loopback warning, continuing delegation, empty permission
preview, expiry and consent controls remain readable without horizontal clipping.
This is developer QA, not Owner acceptance.

Controlled fixtures do not establish actual external MCP clients, provider
accounts, cloud reachability, real unattended bots, other platforms or subjective
Owner experience. #39/#40 and the remaining published acceptance graph remain
open. Root separately owns exact extracted-package and retained-T11 upgrade
checks. No push, release publication, PR/tracker closure or archive is performed
by this worker.

## Checkpoint, independent reviews and final gates

Before the clean review checkpoint, frozen installation passed, typecheck passed
9 tasks (8 cache hits,442ms), lint passed5 tasks (4 cache hits,139ms), and build
passed5 tasks (4 cache hits,226ms). Logs are `frozen-pre-review.log`,
`type-pre-review3.log`, `lint-pre-review4.log` and `build-pre-review3.log` under
`/tmp/patchbay-t12-`. Existing nonfatal Biome information remains explicit.
The full focused file passed24/24 in2.2m (`pre-review2.log`), followed by two
supplemental cases2/2 in16.4s (`extra-pre-review.log`): unsupported MAC tokens are
rejected before SDK persistence/Bearer use, and twelve29-day CLI refreshes keep
inactivity valid before the independent day366 absolute-expiry failure. The file
now has25 cases. Both supplements passed existing behavior and are not RED claims.
No build-output mutation overlapped a test process. Content/newline/35 local-link
checks and `git diff --check` passed. Selected QA hashes are desktop
`fe50aa36236d9cd6df9a124a79a63f9931a9c80fa82aa85e0d2acbef27bff79f` and mobile
`dd32b9957f03d7d3b38b89a12718a0486fc743eb8fff40d4b7b783256c104b55`.

The clean implementation checkpoint is
`ba2b8b9600a00ccd17f14a288ff4fa29d0944517`. Both fresh parallel reviewers verified
the actual clean checkout, pinned refs and nonempty baseline diff, read real
source/installed SDK/contracts and returned before any tracked correction.
Their reports remain separate and verbatim:
[Standards original](t12-review-standards-original.md),
[Spec original](t12-review-spec-original.md).

## Standards

The original report contains two documented P3 groups: explicit multiline arrow
blocks/returns, and named awaited intermediates. It also contains one nonblocking
possible duplication judgment for the token-to-profile transformation. Corrections
use named awaits/explicit returns and one private `withConsumerTokens` transition
for enrollment/refresh. It validates the actual Bearer type/issuer, applies known
expiry and removes pending verifier/redirect state. Public enrollment/refresh
journeys verify it; no test merely mirrors this small transformation.

## Spec

The original report contains two P2s, no unasked scope: actual cancellation's
standard error annotations were rejected, and interrupted writes could retain
temporary credential copies after logout claimed local erasure. Both received
public RED cases before their corrections:

- `review-red-cancel.log` → `review-green-cancel.log`: actual browser Cancel
  produced HTTP400 and no denial completion; bounded standard `error_description`
  and `error_uri` annotations are now accepted only on an error callback, without
  displaying or following their contents. Exact Host/path/issuer/state, unique
  allowed fields and one-use binding remain. The legitimate Cancel and callback
  attack/replay cases passed2/2 in8.4s, with zero token exchanges for cancellation.
- `review-red-temporary.log` → `review-green-temporary.log`: logout left a751-byte
  token-bearing temporary snapshot despite claiming erasure. An actual saved
  private profile was copied into its documented crash-artifact namespace as a
  controlled filesystem fixture; this is not a claim that a process was killed
  at that exact rename instruction. Failed writes now attempt temporary cleanup,
  and logout validates/removes only exact-profile UUID temporary names with
  owned regular mode0600/nlink1 protections. It preserves sibling profiles,
  sibling temporary snapshots and unrelated operator notes (1/1,6.6s). Unsafe
  symlink/hardlink artifacts fail with explicit incomplete-cleanup guidance,
  without touching their targets or falsely claiming local erasure.

The first OS-limit supplement in `review-write-boundaries.log` passed its three
assertions, but the first case did **not** establish a write fault: an actual
`resource.getrlimit` probe showed `/bin/sh ulimit -f1` is1024 bytes here, larger
than the normal profile, so that command merely timed out at browser handoff.
That false coverage claim was caught before delivery and is not counted as fault
evidence. The two link-boundary checks remain valid supplemental coverage.
`review-write-fault-corrected.log` then failed an overstrict SIGXFSZ expectation:
Node reported recoverable `EFBIG` with exit1 rather than terminating by signal.

The corrected public fixture supplies a bounded, larger string client ID in its
actual HTTP registration response so a profile write exceeds the real OS limit.
`review-red-write-limit.log` exposed generic `COMMAND_FAILED`; safe native-EFBIG
translation then passed1/1 in4.3s (`review-green-write-limit.log`), with no browser
handoff and no remaining temporary copy. This exercises the actual OS limit and
public SDK persistence, without a production fault hook or internal mock. It is
separate from the explicit SIGKILL/held-refresh case already verifying crash
rotation safety.

After all corrections, typecheck passed9 tasks (8 cached,440ms), lint passed5
tasks (4 cached,150ms) and build passed5 tasks (4 cached). Existing Biome
information is nonfatal. The complete focused consumer file passed30/30
(`review-focused.log`), including both original Spec corrections, actual EFBIG,
unsafe temporary links, the independently maintained-inactivity absolute expiry
and all earlier restart/refresh/no-retry/custody cases. No source/build mutation
overlapped tests. Original report SHA-256 values are Standards
`d0273835f1cca09741127db579b532ab28a86686792f6e6dd062e3609abf0c53`
and Spec `0568aa4a5260153057997f666a88086e2d5c1163978ad08998c1eb44374e74ea`.

The clean correction checkpoint is
`6bc2d3c5f4c10611ad7a6793285ddf604ac7d349`. The complete focused run passed30/30
in2.7m; build elapsed240ms. Both original actual-tool reviewers inspected the
exact committed delta from `ba2b8b9`, retaining their original obligations, before
the final full-suite run. Reports remain separate and verbatim:
[Standards follow-up](t12-review-standards-followup.md),
[Spec follow-up](t12-review-spec-followup.md). Standards confirms both documented
groups and the duplication judgment resolved, with zero new findings. Spec
confirms both P2s resolved, with zero unresolved/new findings or scope creep.

## Final complete gate and integration handoff

The complete root `pnpm test` passed at clean
`d6a5f258e2f7d3511fcfc4a7f89061218ad87fa4`, whose application/test source is
unchanged from the reviewed correction checkpoint `6bc2d3c`. The actual runner
passed **264/264 runtime cases in 22.7 minutes**, comprising the 234 existing
cases and all 30 new consumer CLI cases. Turbo reported 6 successful tasks,
5 cached, in 22m43.8s. The same command then passed the existing fresh frozen
installation/build-cache regression: all 5 cold build tasks reported MISS and
the public Owner journey passed, followed by all 5 restored build tasks reporting
HIT and the public Owner journey passing after a fresh frozen installation.
That regression passed 1/1 with zero failures in 26361.168583ms. The full command
exited 0 with `real 1390.31`, `user 1092.20`, `sys 198.85` seconds.

The exact command was `/usr/bin/time -p pnpm test`; its complete output remains
at `/tmp/patchbay-t12-final-test.log`, SHA-256
`e51fb4a86bd6022e07d41ef2b8d15c1b7e8ee3960c216b1c8244f798e728d537`.
No source or build-output mutation overlapped the runtime suite or cache
regression. The worker's session 62660 completed, and the post-run process audit
found no remaining assigned-worktree, cache-checkout, Playwright or browser jobs.
An independent open-file cwd audit found no Node runtime/build/test process in
the assigned checkout. Root kept its build/runtime/test jobs idle through the
complete gate.

Ordered commits are the implementation `ba2b8b9`, review corrections `6bc2d3c`,
and verbatim followup preservation `d6a5f25`; this final record is documentation
only. The original and followup reports remain separate and unchanged. Followup
SHA-256 values are Standards
`cf6084a8457becb450139daf84d0c4ddb5319dd22084b309f08f95834928e7ae`
and Spec `2df589598e283d595469c32ccd01ac836ff2d7e9436514af25b9cec5d49f381e`.
The final screenshot hashes still match the visually inspected artifacts above.
The final documentation-only difference passed `git diff --check`; six UTF-8
Markdown files passed final-newline/fence checks and all 48 local link targets
existed.

This completes the worker's bounded issue implementation and verification.
Integration, extracted-package and retained-installation upgrade checks,
push/PR/tracker updates, release evidence, archival and the rest of the approved
issue graph remain with the root orchestrator. None of those pending root checks
is claimed by this worker's successful source/runtime/cache gate.

## Root integration and exact-package verification

Root integrated the four ordered commits as `be2c956`, `a5c68af`, `6dbbe09`
and `ef3d6cc6d06333703e2902087392bc1055bf6453`. The only difference from the
clean worker handoff is the orchestration selection ledger. Application, tests,
dependencies and release inputs match the reviewed and fully tested source.
The application tree is `f71da66364cd68737cd9b736d443181a4e4c2e89`, packages
`ee1d788f5fe583788553f70058331c9348b169df`, and scripts
`d87e57b19d9de5ca6aeb5c267d521435d017ea1a`.

Sequential root checks passed after the entire worker runtime/cache command
exited: frozen installation141ms, build5/5 cached96ms, typecheck9/9 cached12ms,
and lint5/5 cached12ms. The repository-wide Biome check freshly inspected201
files in90ms, with one nonfatal warning and two informational messages. Release
assembly passed in78.494 seconds. Logs and exact command/timing metadata are
`/tmp/patchbay-t12-root-{install,build,types,lint,release}.log` and
`/tmp/patchbay-t12-root-checks.json`. These cached checks do not substitute for
the worker's actual264-case run and cold/fresh-install regression above.

The exact macOS arm64 archive is preserved at
`release/evidence/t12-6bc2d3c/patchbay-0.1.0-darwin-arm64.tar.gz`:
**261,006,035 bytes**, SHA-256
`ac9eb8a7e3db1718273f7bb6f2f2eac6526802af35720d96e8f01206aa35fb5f`.
Source/copy chunked SHA-256 and byte counts match. Root independently extracted
that archive, verified all1,241 symbolic links remained contained, and passed
the complete30-case consumer CLI file against its extracted CLI in2.8 minutes
(215.989 seconds including extraction/cleanup). This covers actual browser
enrollment, isolated private profiles, concurrent rotating refresh/restart,
readable/JSON tools, no invocation/rotation replay, revoked/expired authority,
TLS, metadata substitution, callbacks, cancellation and interrupted-file cleanup.
The successful temporary extraction was removed.

The complete retained-T11-to-T12 launcher/browser upgrade passed in124.353
seconds. The retained T11 archive is the exact260,991,394-byte package with
SHA-256 `1545ed77cc53f0576fe42ff590ebb79383c20f5767f5f8574cb2414cc5356549`.
The new CLI first enrolled and searched/described against that old server.
Upgrade preserved three old browser access/rotating-refresh authorizations,
tool/Connection IDs, independent credentials, and the exact three old history
rows with their existing labels. The same private CLI profile then invoked
after upgrade and Owner recovery, and again after another ordinary server and
consumer restart, without enrollment. Final history had eight metadata-only
rows, including all three original IDs/labels, and the fixture observed exactly
seven intended calls, zero denied dispatches, no cookies and no foreign
Connection credentials. This upgrade uses no controlled clock; CLI expiry and
serialized refresh are independently covered by the extracted-package cases.

The first root upgrade attempt failed after99.266 seconds because the temporary
browser verifier used an ambiguous heading selector: three consent headings
matched before callback. It is retained as
`/tmp/patchbay-t12-root-upgrade-initial-failed.log`, with its private failure
evidence and initial metadata preserved. Root changed only that temporary
verifier to await the exact `Client authorized` callback heading, then reran the
entire upgrade from a fresh installation. No product source changed; the first
attempt is not an upgrade pass. The successful result is in
`/tmp/patchbay-t12-root-upgrade.log`; package output is
`/tmp/patchbay-t12-root-packaged.log`, and both attempts/timings remain in
`/tmp/patchbay-t12-root-public-checks.json`.

Root had already visually inspected the actual1280×750 desktop and390×890 mobile
consent artifacts. Final integrated bytes and hashes exactly match those images;
no additional visual acceptance is inferred. Post-check process inspection found
no owned worker/cache/package/upgrade/Playwright jobs. Successful temporary
installations were cleaned; private evidence from the failed verifier remains
separate. Root checks never overlapped the worker gate or one another. Main
merge, public release and real-provider/client/bot/platform/Owner acceptance
remain separate from this verified integration.

Issue #21 is CLOSED with all three criteria checked and readiness removed;
state, body, labels and the closure comment were read back. Root preserved the
exact archive, selected QA, all reports and ordered commits before requesting
managed archival once. The archived-worktree artifact and removed checkout were
both verified. Parent #1 remains open for the remaining approved graph.
