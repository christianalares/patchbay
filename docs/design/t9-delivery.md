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
