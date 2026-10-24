# T10 — Reset an Access Group's access

Issue [#19](https://github.com/christianalares/patchbay/issues/19), under current
[spec #1](https://github.com/christianalares/patchbay/issues/1),
[D2](owner-access-contract.md), [D3](consumer-oauth-contract.md),
[D4](tool-policy-contract.md), [D5](upstream-profiles-contract.md), and ADRs
[0014](../adr/0014-group-bound-consumer-oauth.md) and
[0015](../adr/0015-tool-discovery-and-live-dispatch-policy.md).

Fixed baseline `9d876e5037869ed5482b08dbeff9c5d7c1cbff52`; assigned managed
checkout `/Users/christian/.codex/worktrees/t10-reset-access/patchbay`. Actual
zsh/cwd, clean exact baseline, writable checkout, Node 24.21.0 and pnpm 12.6.0
were verified before changes. Effective full access, approval never. Read live
parent/selected bodies/comments, native blocker #16 (closed), repository guides,
implementation handoff, contracts/ADRs and T4–T9 delivery records. Used the required
implement, TDD and code-review skills. Root owns integration, push, PR/tracker,
packaging and archival; this worker owns the bounded implementation commits.

## Delivered behavior

The group inspector's **Reset access** action explains its effects and requires
the current Owner password. Failed submission retains that password and the
selected group revision/generation. Confirmed success shows the replacement
Enrollment Password masked until an explicit Show action. Dismissal/navigation
clears it, and an observed Owner authorization failure clears protected overlays.
The secret is never automatically copied or put in a query cache. Start/Hono
explicit secret responses use no-store.

Authenticated local-online profiles and explicit remote targets use
`access-group reset-access --id GROUP_ID --input-stdin`, with JSON
`{currentPassword,revision,generation}` from `access-group inspect`. The equivalent
HTTP endpoint is `POST /api/management/v1/access-groups/:id/access/reset`; its
body contains only those three fields. It rejects contradictory body IDs instead
of silently overriding them. Both transport adapters call the same Owner-enforced
service and browser-safe contract. Ordinary CLI JSON contains only
`{reset,accessGroupId,revision,generation}`. Secret delivery requires an interactive
terminal or an explicitly selected new mode-0600 file; existing output paths fail
before the reset request. No password/token enters argv.

The service verifies the current Owner password outside the coordinator, then
rechecks that proof and the exact group revision/generation inside the existing
installation coordinator and a short synchronous SQLite transaction. It generates
32 random bytes with the enrollment-purpose prefix, replaces the generation-bound
digest/encrypted copy, advances group generation/revision and revokes every live
authorization through the existing tombstone/family helper, all atomically.
Consumed records retain their original expiry under T9's retention predicate.
No transaction/coordinator spans upstream or human waits. The existing synchronous
final native-request gate orders reset against provider handoff.

All old enrollment/proof/interaction/code/access/refresh authority is rejected.
Other entries in a shared remembered-browser bundle survive. The group ID/MCP URL,
Connection credentials, grants, tool modes, selections, blocks and classifications
stay intact. Client registrations remain independent software registrations.
Reset-first denies later handoffs, even after preparation; dispatch-first work
may finish once. Stale asynchronous issuance cannot restore old-generation access.

Protocol Interaction records now carry their original generation-bound account
at first persistence, before the enrollment page is visited. Reads and updates
fail closed after reset rather than rebasing an old interaction to the new group.
**Upgrade limit:** incomplete pre-T10 interactions lack this binding and must be
restarted even without a reset. Existing registrations, remembered group proofs
and established client credentials retain their ordinary continuity. New stamped
interactions retain the normal restart behavior.

A committed reset is never rolled back or automatically retried after response
or output loss. Browser/CLI feedback directs the Owner to a fresh password-checked
reveal. CLI response parsing, file writes/sync/close and receipt delivery preserve
that guidance; cleanup failures cannot erase an earlier meaningful operation
failure. A stale repeated reset cannot rotate the current generation again.

## Public evidence and limits

The seam is a built running installation with temporary durable state, actual
browser/OAuth/callback listeners, public management/MCP/CLI requests and controlled
HTTP upstreams. Invocation/credential markers are separate from discovery. No
private-row assertions, internal service mocks, production test hooks or permanent
trivial source/string tests were added.

Genuine vertical RED → minimal GREEN logs are under `/tmp/patchbay-t10-`:

- `red-owner.log` → `green-owner.log`: missing reset route returned 404; atomic
  group reset, same-client profiles, new enrollment and another shared-Connection
  group passed 1/1 (5.3s).
- `red-cli.log` → `green-cli.log`: absent command returned `COMMAND_INVALID`;
  private-file preflight, remote/profile parity and reveal recovery passed 1/1
  (8.1s).
- `red-dashboard.log` → `green-dashboard.log`: reset action absent; hydrated
  failed-password retention, explicit masked success and clearing passed 1/1
  (6.2s).
- `red-target.log`: a contradictory body group ID was silently overwritten and
  reset succeeded. Strict shared body validation now rejects it; `matrix3.log`
  includes the passing authority/stale/target matrix.
- `red-unvisited-interaction.log` → `green-unvisited-interaction.log`: an old
  protocol interaction's first landing returned 200 after reset; generation-bound
  persistence rejects it with 400 and new enrollment works (1/1, 4.5s).
- `red-cli-receipt.log`: malformed success metadata after commit produced generic
  `COMMAND_FAILED`; safe receipt parsing now reports `RESET_UNCONFIRMED` with
  reveal guidance. Its focused passing result is retained in
  `green-receipt-browser.log` alongside the separate browser harness failure.
- `red-cli-close.log`: a private output-file close failure after commit produced
  generic `COMMAND_FAILED`; output cleanup/delivery now preserves reset uncertainty.
  Subsequent verification is recorded below.

Supplemental public cases cover old password exactness (no trim/case folding),
remembered proof, pending pre-proof and proved-consent interactions, unexchanged
codes, original/current/twice-rotated refresh lineages, multiple authorizations
sharing one client ID, stable URL, other-group proof/access/refresh/invocation,
restart, absent/consumer/enrollment authority, CSRF, malformed/unknown/stale inputs,
wrong current password, preserved complete tool policies, safe metadata/logs,
held discovery/SDK/final DNS, dispatch-first completion, held token request bodies,
and three iterations each of concurrent code/refresh issuance versus reset.

Committed response-loss fixtures prove exactly one reset and reveal recovery
through both browser and CLI. The CLI fixture drops a completed reset response
or corrupts only its public receipt. Output faults preload the external Node
`fs/promises.open` boundary for the explicitly chosen output file; they change no
Patchbay module. Final DNS preloads the external Node resolver. Clock advancement
uses the existing external installation clock. File-size-limited serving verifies
failed reset requests preserve old authority across restart, without claiming to
pin the fault to a particular SQLite page or transaction statement. Concurrent
protocol tests sample serialized outcomes; they do not inject a crash at every
library/storage instruction.

`matrix1.log` passed 4/5: the final reveal exceeded the existing ten-step-up
rolling budget. The corrected harness advances the existing external clock by
300001ms after the stale-reset assertions before reveal; no throttle was relaxed.
`matrix2.log` preserves one interrupted test/12 not run after a source-edit script
failed and the shell continued into the old matrix. No result is claimed for that
run. `matrix3.log` passed all 15 cases in 1.2m. `matrix4.log` passed 18/19 in 2.0m;
the browser response-loss case had already recovered the current secret but tried
to click navigation behind its modal. Its first correction sent visibilitychange
to document, while installed Query 5 listens on window; both harness failures are
retained. `build-receipt.log` records a TypeScript generic-union inference error
corrected with a single typed receipt result before further runtime checks.

Frozen installation passed in 2s with reused dependencies. Builds/typechecks ran
regularly and sequentially with tests. No tests overlapped Turbo build/typecheck
output mutation. Initial and intermediate cache hits are cached evidence, not
claims of executed compilation. Final checkpoint checks, independent reviews,
selected visual QA and the required post-review full root test/cache gate follow
below. Real provider/client/platform and Owner acceptance remain
their published issues; #20 Activity views/retention and #21 consumer CLI remain
separate work.

## Checkpoint checks and developer QA

The final custody/browser correction passed **3/3 in 14.7s**
(`green-close-browser.log`): malformed committed receipts, output-file close
failure, and browser response loss followed by password-checked reveal and
observed session-loss clearing. The browser uses the installed Query 5 window
visibility event; no application-only focus hook was added.

A separate actual macOS pseudoterminal check passed **1/1 in 4.4s**
(`terminal-qa.log`), using `/usr/bin/script` and the built CLI. A private mode-0600
JSON file supplied stdin while stdout was a terminal. The transcript contained
the generated Enrollment Password and metadata, with no echoed Owner password,
Management Credential or old Enrollment Password. That new secret enrolled a
client; the old access token failed. The temporary QA source is preserved at
`/tmp/patchbay-t10-terminal-qa.spec.ts`, removed from the checkout after the run.
This is developer terminal QA on macOS, not native-platform or Owner acceptance.

Sequential pre-review checks passed: build five tasks/four cache hits (191ms),
typecheck nine tasks/eight cache hits (358ms), lint five tasks/one cache hit
(174ms), with the existing nonfatal warning/informational suggestions. Exact logs
are `build-checkpoint.log`, `types-checkpoint.log`, and `lint-checkpoint.log`.

Selected hydrated [desktop](artifacts/t10-reset-desktop.png) and
[mobile](artifacts/t10-reset-mobile.png) captures were copied deliberately from
ignored Playwright `testInfo.outputPath` output and both inspected. Effects,
retained masked input, actionable error and reachable buttons fit without clipped
content. Routine tests do not rewrite these tracked images. SHA-256 values:

- Desktop: `49bb69cab95f313da1ee3524bebde858f32c8af205d990a3b8996bae69cd1061`.
- Mobile: `3c3666eb9b88e006c19212364643d00d6cbcd65e904e692c6a8279545286d30a`.

No new UI primitive was needed; existing officially generated Base UI/Mira
components, TanStack Form/Query/Start registries and pushmodal wrapper are reused.
Checked the installed oidc-provider 9.13.0 Interaction payload/adapter contract,
Query 5.104.5 focus listener, and existing exported form/Start APIs. No private
library method or downloaded code was used. The independent review reports and
post-review complete root gate are recorded below.

Primary references consulted alongside the exact installed packages:
[oidc-provider adapter contract](https://raw.githubusercontent.com/panva/node-oidc-provider/v9.13.0/example/my_adapter.js),
[TanStack window focus](https://tanstack.com/query/latest/docs/framework/react/guides/window-focus-refetching),
and [Node FileHandle close](https://nodejs.org/docs/latest-v24.x/api/fs.html#filehandleclose).

The complete pre-review reset matrix passed **21/21 in 1.7m**, no failures/skips
or interruptions (`/tmp/patchbay-t10-matrix-checkpoint.log`). It includes actual
Start replay/foreign-Origin/Management-Credential denial alongside Hono boundary
checks, all committed-response/output uncertainty cases, and every race/policy/
restart case above. This is focused evidence; the complete repository/cache gate
had not yet run at this checkpoint.

## Independent original reviews and corrections

Clean checkpoint `639d55ea5dddf3b2091d6bbb2d5b71bd18b1cd71` contains the
nonempty 17-file comparison from the fixed baseline and one issue commit.
Exactly two fresh fork-none actual-tool read-only reviewers checked that pinned
source in parallel. Standards received the complete source inventory and all
12 labeled Fowler heuristics with repository overrides/tooling exclusions. Spec
independently read the live issue/parent/native blocker and contracts. No tracked
edits were made until both original reports returned. Their originals remain
separate and verbatim:

- [Standards original](t10-review-standards-original.md): one P3 documented
  readability finding across three multiline arrow callbacks; no other
  documented breaches or actionable heuristics.
- [Spec original](t10-review-spec-original.md): one P2, a closed stdout receipt
  pipe could emit an unhandled stream error after reset committed, bypassing
  structured uncertainty/reveal guidance. No additional missing/wrong behavior
  or scope creep was found.

The Standards correction gives all three callbacks explicit blocks/returns.
The Spec public regression destroys the real CLI child's stdout read pipe before
its reset receipt. **RED** `review-red-pipe.log` produced a raw `node:events`
crash instead of structured JSON after the reset. The delivery promise now also
owns the stdout error event; success removes that listener, and an error retains
it through the corresponding stream event. Normal failure cleanup and
`RESET_OUTPUT_UNCONFIRMED`/password-checked reveal guidance can then complete.
This uses the external OS pipe boundary, with no application test hook or
internal mock. Subsequent focused checks, the committed fix, same-axis exact-delta
follow-ups and final whole-repository gate follow below.

The correction passed **3/3 public cases in 18.1s**
(`/tmp/patchbay-t10-review-green-pipe.log`): closed receipt pipe with exactly one
committed reset/reveal recovery, CLI private-file/profile parity, and the
hydrated dashboard/Start security journey. The RED remains intact. Sequential
review checks passed: build five tasks/three cached (2.14s), typecheck nine
tasks/seven cached (1.228s), lint five tasks/three cached (154ms), in
`review-build.log`, `review-types.log`, and `review-lint.log`. Existing nonfatal
warning/informational diagnostics remain. The closed-pipe case is the 22nd reset
case; the final full repository run must include it.


The correction is committed as `75262279d74cbbfb8a9fd0dc159f5d7741a55e3c`.
Both same-axis actual-tool read-only follow-ups reviewed that clean pinned HEAD
and complete seven-file delta while retaining every original obligation.
[Standards follow-up](t10-review-standards-followup.md) and
[Spec follow-up](t10-review-spec-followup.md) are preserved verbatim: **zero
outstanding/new findings on each axis**. They ran no tests or builds. Application,
test and release inputs remain exactly that reviewed source; later review-record
and final-evidence commits change documentation only. The required final complete
root `pnpm test`, including cold/fresh-install cache restoration, followed these
reviews; its completed result is recorded below.

## Final whole-repository gate

On clean `7a141dc8a1b55ef460f84bde749af6d17a11ac57`, with application, test and
release inputs identical to reviewed `75262279d74cbbfb8a9fd0dc159f5d7741a55e3c`,
the complete root **`pnpm test` passed, exit 0**. All **221/221 public runtime
cases passed in 19.1m**: the existing 199 plus all 22 reset cases, with zero
failures, skips or interruptions. Turbo reported six successful tasks, five
prerequisite build cache hits and the actually executed test task
(19m4.457s). This includes every original consumer/revocation/management/dispatch/
policy regression alongside the reset cases and reviewed closed-pipe correction.

The same command then passed **`test:build-cache`, 1/1 in 27.19s**: all five
build tasks reported **MISS** for the cold build and its public Owner journey
passed; after a fresh frozen installation all five builds reported **HIT**, and
the restored-build public Owner journey passed. Zero cache-test failures,
cancellations or skips. Total root command elapsed **1171.803 seconds**. Exact
output is `/tmp/patchbay-t10-final-test.log`, SHA-256
`15df0a493598ec245a3dde5f5cc0274a0d6520af946378b625c141a09d59f4b2`.

Final prerequisites ran sequentially before that gate:

- `pnpm install --frozen-lockfile`: passed, 0.054s command elapsed.
- `pnpm build`: passed, all five tasks restored from cache, 0.093s elapsed.
- `pnpm typecheck`: passed, all nine tasks restored from cache, 0.094s elapsed.
- `pnpm lint`: passed, fresh root Biome plus all five cached package tasks,
  0.210s elapsed; existing nonfatal warning/informational diagnostics remain.

Exact logs are `/tmp/patchbay-t10-final-{install,build,types,lint}.log`;
`/tmp/patchbay-t10-final-timing.json` records actual command exits and wall times.
No tests overlapped build/type output mutation. No application/test/release input
changed after reviewed `7526227`. Final evidence changes documentation only.
The tested tree IDs remain `apps:f76ec2ed1188b75e77178b0dafa50acf5da69a0e` and
`packages:516cc7f873683e52fad913f6de79d508bf4f3bc5`.

Both selected QA image hashes still match the inspected values above. No
checkout-owned Node/pnpm/Playwright/Turbo or cache-test processes remained after
command completion. The checkpoint and review RED failures remain preserved;
none is silently counted as a passing final gate. Provider/client/platform/Owner
acceptance and root packaged integration remain separate.

Ordered commits before this final evidence append:

1. `639d55ea5dddf3b2091d6bbb2d5b71bd18b1cd71` — atomic reset, public adapters,
   browser/CLI custody, public cases and initial evidence.
2. `75262279d74cbbfb8a9fd0dc159f5d7741a55e3c` — both review corrections,
   genuine closed-pipe RED/GREEN, original reports.
3. `7a141dc8a1b55ef460f84bde749af6d17a11ac57` — clear follow-up reports,
   documentation only.

The final documentation-only evidence commit's exact SHA is supplied in the
root handoff to avoid a self-referential commit ID.

Final content/newline/fence checks passed for all six changed Markdown files and
36 local file/line targets; full baseline-diff and working-tree whitespace checks
passed. The raw final log and both selected QA hashes matched independently.


## Root integration and exact-package verification

Root integrated the ordered worker commits as `19e0262`, `27b5120`, `57132ff`
and `badd5fbf9372cd7081481eceeb5237003ced32a5`. Compared with clean worker
`01c1a237597135536b9c0f25365b62234a855e7a`, only the root orchestration ledger
differs. Application/test/release inputs are identical; the `apps` and `packages`
tree IDs above match. Root read all four original/follow-up reports verbatim.
Both review axes have zero outstanding findings.

Root frozen installation passed (24ms, no downloads). Build restored all five
tasks (92ms), typecheck all nine (11ms), and package lint all five (12ms).
Fresh root Biome checked 187 files in 106ms: zero errors, the existing one warning
and one informational suggestion. Six changed Markdown files and 36 local targets
passed content/link checks, and whitespace checks passed. These are cached check
results where identified, not a second full runtime run.

`pnpm release` passed. The exact macOS arm64 archive is retained locally at
`release/evidence/t10-7526227/patchbay-0.1.0-darwin-arm64.tar.gz`:
**260,640,568 bytes**, SHA-256
`54a9b10c7d722bce3b14face3e3549ae145915e8863629ec4fd7607ac8362e5e`.
Source and retained copy sizes/digests match independently. The first one-off
checksum helper used `hashlib.file_digest`, unavailable in the host Python;
chunked SHA-256 verification corrected that helper after the copy. No application
source changed and the actual hash check passed before upgrade verification.

All **22/22 reset cases passed in 1.8m against the exact extracted package**,
including every delivery/pipe fault, public authority/race boundary, browser/CLI
journey and failed-write/restart preservation. All **1,241 symbolic links** resolve
inside the extraction. Its private temporary extraction was removed. Output:
`/tmp/patchbay-t10-packaged-tests.log`; runner
`/tmp/patchbay-t10-package-smoke.py` uses the existing public `PATCHBAY_TEST_CLI`
fixture seam. No test overlapped build-output mutation.

The retained T9 archive (SHA-256
`f84623809a93fc2bf63169a46d02369a6dbb7a9bb69d74c47bc171b55308c2f0`)
then passed the complete public launcher/browser upgrade to this exact T10
archive. Its old installation contained two same-provider Connections with
distinct Bearer/header credentials, two groups sharing a Connection, three
client authorizations (two sharing client ID/group), old tool IDs and remembered
browser proof for both groups. After upgrade, existing access/rotating refresh
worked. Current-password reset rotated the password/generation and invalidated
old access/refresh/proof/password while retaining the same URL and Selected tool
approval. New-password enrollment and the other group's remembered proof worked.
Restart and local Owner recovery retained these outcomes. Exactly **four intended
upstream calls**, **zero denied dispatches**, no forwarded cookies or foreign
Connection credentials, and no checked secret canaries in ordinary output.

The first upgrade attempt stopped before browser enrollment: the temporary
Playwright flow directory lacked its ESM `package.json` marker, so importing the
public helper failed. Added that marker, verified one selected test with `--list`,
and reran the entire journey from fresh temporary state; no product change or
clock advancement was used. Original failure is retained in
`/tmp/patchbay-t10-upgrade-complete.log`; final passing output is
`/tmp/patchbay-t10-upgrade-final.log`. The runner is
`/tmp/patchbay-reset-upgrade-smoke.py`, with temporary public browser flows in
`/tmp/patchbay-t10-upgrade-flow`. The successful private installation was cleaned
up. This harness correction is distinct from product RED/GREEN and does not
replace or conceal the first result.

Root actually inspected the tracked 1280×720 desktop and 390×844 mobile captures.
Warnings, selected group, retained masked failed password, actionable feedback and
controls fit without horizontal clipping. Final integrated hashes match both
inspected images above. This developer QA is separate from #40 Owner acceptance.
All root release/package/upgrade commands have completed; their owned temporary
server/fixture processes stopped. Actual provider/client/platform/Owner gates
and parent #1 remain open; #20 Activity and #21 consumer CLI retain their scope.
