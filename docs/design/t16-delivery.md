# T16 — OAuth app guidance and agent prompts

Implements [#25](https://github.com/christianalares/patchbay/issues/25) against
fixed baseline `9ac18311d217262c0edebac145b8be52772a56cb` in the exclusive managed
checkout `/Users/christian/.codex/worktrees/t16-oauth-app-setup/patchbay`.

## Authority and source

The first actual shell probe passed with `/bin/zsh`, exact cwd/Git toplevel and
HEAD, clean tracked/index/untracked state, writable checkout and pnpm 12.6.0.
Effective full access, network and approval never were used without a sandbox
override. Root owns integration, pushing, PR/tracker updates, package/old-install
upgrade checks, archival and next issue selection. This worker changes only its
assigned checkout; no linked application session or additional orchestrator was
started.

Read the complete standalone handoff, exact implement/TDD/code-review skills and
workflow/tests/mocking references; AGENTS, glossary, architecture/dashboard/data
access/code style/workflow/tracker/domain guides; implementation handoff,
accepted interview outcomes, D4–D8 and relevant ADRs, integrated T14/T15 source,
README and delivery evidence. Fresh live parent #1 and #25 bodies/comments and
native blockers were fetched independently. At review preparation #25 was OPEN
with one root progress comment; #1 was OPEN with 18 comments; #24/#7 were CLOSED.

Frozen install passed with 507 reused packages. Inspected the installed public
`@modelcontextprotocol/client@2.3.1` `registerClient` signature and implementation:
it performs one request but does not enforce the selected returned client method.
The existing explicit D5 DCR profile remains selected, despite SDK/spec deprecation;
no CIMD or alternate OAuth engine was introduced. Checked the official
[MCP authorization specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization).
No actual external provider account or consent was needed or claimed.

## Delivered behavior and boundaries

A strict public setup projection enables an Owner to preview the exact stable
callback before registering an app or supplying client credentials. Preview
validates the app/issuer/endpoints/network/resource and current Connection
revision, without app registration, authorization or persistence. Callback
computation is shared with the existing lifecycle and uses the configured
canonical origin plus exact issuer/appId, preserving T15 callback identity.

The dashboard shows active applied setup, saved app setup preview and the last
submitted draft separately. Pending authorizations retain pinned inputs. Current
origin changes show both old and current callbacks with explicit provider app
repair and fresh-authorization guidance. A failed setup preserves the previous
app/grant and keeps entered form values in the mounted TanStack Form. Sensitive
values are not placed in query caches, guidance receipts, logs or prompts.

Prompt compilation accepts only explicitly public fields, including public
client ID, current callback/origin, exact issuer/app/resource/method and scopes.
It cannot accept a credential record, arbitrary object path, environment/file
reference or executable template. Structured prerequisites/steps retain unique
stable IDs, at most 32 combined and 2,000 characters each, with optional labelled
HTTPS docs and four allowlisted value references. Provider prose renders escaped
text and becomes delimited untrusted JSON in copied/printed prompts. Supplied
labels do not establish official provenance or permission to execute, message,
provision apps, log in or consent.

Current custom setups report Owner-local origin with unavailable catalog
revision/digest explicitly. Full Provider Catalog ingestion and catalog update
application remain #26/#27; required provider recipes and real provider/client/
platform/Owner checks retain their own issues. A fixture cannot establish account
eligibility, Google app publishing/verification or durable consent.

Explicit supported MCP registration still happens only on Save, after exact
metadata/resource/endpoint/method approval, through the public SDK with bounded
network and no retry. Returned client-method substitution now fails safely.
Denied/malformed/lost registration preserves the prior complete saved setup.
OpenAPI uses operator app registration; no automatic Google registration is
invented. Working grants survive failed replacement, and same-definition
Connections keep independent requested scopes and credentials.

[README grammar](../../README.md#oauth-app-guidance-and-agent-prompts) records
`connection oauth-guidance` / `oauth-prompt` with authenticated online `--url` or
private `--profile`, non-secret stdin previews and structured output. Without
stdin, prompt selects applied setup when available, otherwise saved preview;
`--saved-setup` explicitly selects saved instructions. GET/POST
`/api/management/v1/connections/:id/oauth/guidance` adapt the same Owner service.
Existing primitives, registered queries/mutations and the current form are reused;
no new generated primitive was needed.

## Public TDD and failures

All tests use built running temporary durable installations, public Owner
management/browser/CLI/consumer MCP seams and controlled issuer/resource traffic.
No private DB-row assertions, internal service mocks or production-only test hooks
were introduced. Browser copy is a real permitted clipboard write/read and equals
the structured guide's prompt; local-online and remote-profile CLI text matches
its structured public guide exactly.

Genuine sequential RED → GREEN evidence is retained under `/tmp/patchbay-t16-`:

| Cycle | Actual RED | Actual GREEN |
| --- | --- | --- |
| 1 | Draft-guidance operation returned 400 | `green1.log`: 1/1, 5.0s |
| 2 | CLI rejected the new guidance command | `green2.log`: 1/1, 6.6s |
| 3 | Browser preview button absent | `green3.log`: 1/1, 6.5s |
| 4 | Exact app/issuer/resource binding absent from public guide | `green4.log`: 1/1, 5.0s |
| 5 | Applied MCP resource was incorrectly null | `green5b.log`: 1/1, 6.2s |
| 6 | DCR accepted returned method substitution | `green6.log`: 1/1, 5.0s |
| 7 | Saved app instructions lacked the unapplied-preview cue | `green7.log`: 1/1, 5.0s |
| 8 | Expanded modal scrolled horizontally by 75px | `green8.log`: browser plus corrected OpenAPI case 2/2, 11.0s |

Preserved incidental failures are not reclassified as intended REDs:
`build3.log` failed from an overly broad import text replacement; `build3b.log`
corrected it. `green5.log` reached the intended safe callback failure but expected
400 instead of the established 503; corrected `green5b.log` passes the original
working consumer call and secret-boundary assertions. `focused1.log` completed
9 passed / 1 failed in 52.9s because the new OpenAPI create fixture omitted the
existing required `protocolVersion`; production validation was preserved and the
corrected case passes in `green8.log`. `format1.log` exposed new control-regex and
array-key errors; subsequent formatting/style corrections pass. An initial
screenshot read ran after Playwright had cleaned its previous output; no visual
inspection was claimed from that missing file.

The original bad desktop/mobile captures are retained at
`/tmp/patchbay-t16-failed-qa-{desktop,mobile}.png`. Their actual clipping motivated
the dialog-specific width check and min-width fix. Selected final tracked QA is
copied from the browser test's actual `testInfo.outputPath` output and visually
inspected. Final images/checks and independent reports are recorded below.

## Checkpoint verification

Before independent review: `pnpm typecheck` passed 9/9 (2 cached), 3.728s;
`pnpm lint` passed 5/5 (1 cached), 256ms; `pnpm build` passed 5/5 (4 cached),
223ms. Logs: `typecheck2.log`, `lint1.log`, `build-checkpoint.log`. Biome's one
optional-chain warning and two template-literal infos predate this issue.
`pnpm format` passes after correcting the new findings.

`focused-checkpoint.log` passes all 10 public guidance cases in 52.8s.
`affected-checkpoint2.log` passes the enhanced browser/clipboard/documentation
and applied-versus-saved CLI selection cases 2/2 in 13.2s. Later naming-only
cleanup passed typecheck 9/9 (6 cached), 2.773s; lint 5/5 (3 cached), 177ms;
build 5/5 (4 cached), 225ms (`*-checkpoint.log`, `build-checkpoint2.log`).
README/delivery content, Markdown structure and 31 local links/anchors passed;
`git diff --check` passed.

Selected hydrated QA from `affected-checkpoint2.log` at 1280×720 and 390×844:
[desktop](artifacts/t16-oauth-guidance-desktop.png) and
[mobile](artifacts/t16-oauth-guidance-mobile.png). The modal itself has no
horizontal overflow, callback/issuer/resource wrap, and content scrolls vertically.
The browser test also checks escaped malicious markup, zero external documentation
requests, safe link attributes, actual copy equality, failed input and inert script
markers. These are developer QA, not Owner acceptance.

Independent review reports, the complete post-review root test/cache gate and
exact ordered commit handoff follow below.


## Independent review checkpoint

Clean implementation checkpoint `6a174dea842a449db980069c3845d97ee7619280`
contains the single commit `feat: guide OAuth app setup and copy public prompts
(#25)` after the fixed baseline. The baseline resolved and the three-dot diff
was nonempty before delegation. Exactly two fresh fork-none actual-tool read-only
reviewers ran in parallel. No tracked edits occurred until both originals arrived.
The Standards prompt included the full standards inventory and all twelve labelled
Fowler heuristics with repository overrides/tooling exclusions. Both reviewers
independently checked actual source, clean HEAD, commits, live issues and contracts;
neither started build/test/runtime jobs, additional agents or application sessions.

## Standards

[Separate original report](reviews/t16-standards-original.md), verbatim:

No documented-standard breaches or actionable Fowler smells found.

Verified `/Users/christian/.codex/worktrees/t16-oauth-app-setup/patchbay` is clean at `6a174dea842a449db980069c3845d97ee7619280`. Baseline `9ac18311d217262c0edebac145b8be52772a56cb` resolves; `git diff 9ac18311d217262c0edebac145b8be52772a56cb...HEAD` is nonempty. The commit list contains exactly `6a174de feat: guide OAuth app setup and copy public prompts (#25)`.

Read the changed source, tests, documentation and QA images; root instructions and glossary; every agent guide; ADRs 0010–0018; the requested contracts, handoff and accepted interview outcomes; README grammar; exact code-review/TDD references; and live #25/#1 bodies/comments. Confirmed `CLAUDE.md` links to `AGENTS.md`, with no additional standards files or subtree instructions found.

Shared Owner services retain validation and authority. Browser-safe public projections, registered data factories, dedicated forms, escaped provider text, external-link handling and public-interface tests follow the documented rules.

Evaluated all twelve heuristics: Mysterious Name, Duplicated Code, Feature Envy, Data Clumps, Primitive Obsession, Repeated Switches, Shotgun Surgery, Divergent Change, Speculative Generality, Message Chains, Middle Man and Refused Bequest. Applied repository overrides and excluded mechanically enforced concerns.

This review was read-only: no edits, builds, tests, runtime jobs, private database inspection, tracker writes, pushes, sessions or spawned agents. Runtime results in delivery records were inspected, not independently rerun.

## Spec

[Separate original report](reviews/t16-spec-original.md), verbatim:

Actual-tool review verified the clean assigned checkout at HEAD `6a174dea842a449db980069c3845d97ee7619280`, resolving baseline `9ac18311d217262c0edebac145b8be52772a56cb`, the nonempty three-dot diff, and the expected single commit. Independently fetched live #25/#1 with comments and native blockers; #24/#7 are closed. Read repository rules, accepted contracts, handoff, delivered lifecycle source, changed source and tests.

- **P2 — “Remaining steps” repeat completed or pending setup actions.** D6 requires copied prompts to identify “remaining steps and relevant caveats”; #25 requires “origin-aware setup state.” [oauth-guidance.ts:59](/Users/christian/.codex/worktrees/t16-oauth-app-setup/patchbay/packages/services/src/oauth-guidance.ts:59) constructs registration and authorization steps without considering `input.state`. Consequently, saved `authorization-needed`, `authorization-pending`, and applied `connected` guides all instruct the operator to save/register the app and authorize again. For a saved dynamic registration, following these instructions issues another registration; saving also deletes an existing pending attempt. Generate Patchbay’s remaining actions from the actual state: authorize an already registered app, finish/cancel a pending flow, and avoid presenting completed registration/authorization as outstanding work. Retain provider prose separately as reference.

No additional missing requirements or unasked scope identified. Full catalog ingestion/application, required-provider recipes and real-account/client/Owner acceptance remain appropriately separate.

This was read-only source inspection. I edited nothing and ran no builds, tests, runtime jobs or application sessions. The complete post-review root suite/cache gate remains pending.

Original totals: Standards 0; Spec 1, P2 repeated completed/pending actions.

## Review correction

The finding was reproduced through the public running installation in
`red9-review.log`: a saved dynamic-registration guide still instructed registration
and saving. `green9-review.log` passes 1/1 in 5.1s after state-aware action generation.
Saved apps authorize; pending attempts finish/cancel; connected applied grants have
no remaining actions; draft, origin repair and reconnect show their actual next
steps. Provider-provided `referenceSteps` remain separately labelled untrusted
reference, never remaining Patchbay actions. The copied JSON labels these sections
`remainingSteps` and `providerSetupReference`. The test observes exactly one
registration through saved, pending and connected states.

Post-fix typecheck passed 9/9 (5 cached), 1.595s; lint 5/5 (1 cached), 193ms;
build 5/5 (5 cached), 13ms. Logs: `typecheck-review-fix.log`,
`lint-review-fix.log`, `build-review-fix-final.log`. `focused-review-fix.log` passes all 11 cases in 58.7s, including actual browser
clipboard/failed-input/viewport checks after the UI separation. Selected tracked
QA was refreshed from that run and inspected again. Four changed Markdown files
and 37 local links/anchors passed content/link checks; whitespace passed.
Same-axis exact-delta reports and the full root/cache gate follow below.


## Standards follow-up

[Separate exact-delta report](reviews/t16-standards-followup.md), verbatim:

No documented-standard breaches or actionable Fowler smells found in the follow-up delta.

Verified the assigned checkout is clean at `2196b1a74b124b3c5fca1870a209b24dc6365152`. Original baseline `9ac18311d217262c0edebac145b8be52772a56cb` resolves. The ordered commits are exactly:

- `6a174de feat: guide OAuth app setup and copy public prompts (#25)`
- `2196b1a fix: tailor OAuth next actions to setup state (#25)`

Inspected `6a174dea842a449db980069c3845d97ee7619280...2196b1a74b124b3c5fca1870a209b24dc6365152`, current guidance source, contract/UI changes, added public-interface test, documentation and refreshed QA images. The original standards inventory remains unchanged, and the original report is preserved verbatim separately.

State-dependent action generation remains in shared services. The browser derives its payload type from the registry and renders provider reference text safely. The added test observes public state transitions and registration traffic without inspecting private state.

Re-evaluated all twelve heuristics: Mysterious Name, Duplicated Code, Feature Envy, Data Clumps, Primitive Obsession, Repeated Switches, Shotgun Surgery, Divergent Change, Speculative Generality, Message Chains, Middle Man and Refused Bequest. Repository overrides and tooling exclusions remain applied.

Read-only review only: no edits, builds, tests, runtime jobs, private database access, tracker writes, pushes, sessions or spawned agents. Reported verification results were inspected, not rerun; the complete root/cache gate remains pending.

## Spec follow-up

[Separate exact-delta report](reviews/t16-spec-followup.md), verbatim:

No remaining or new Spec findings.

Verified the actual checkout is clean at `2196b1a74b124b3c5fca1870a209b24dc6365152`, both ordered commits match, and the exact delta from `6a174dea842a449db980069c3845d97ee7619280` is nonempty. Refetched live #25/#1 and native blockers; the issues remain open and #24/#7 remain closed. The original Spec report is preserved separately verbatim.

The original **P2 is resolved**. [oauth-guidance.ts:166](/Users/christian/.codex/worktrees/t16-oauth-app-setup/patchbay/packages/services/src/oauth-guidance.ts:166) now generates actions by state: saved apps authorize, pending flows finish/cancel, connected grants have no remaining setup actions, and origin repair/reconnect retain appropriate review steps. Provider recipe text remains separate, escaped, and delimited as untrusted reference in prompts.

The new public regression follows saved → staged/pending → connected and asserts exactly one registration. Inspected RED/GREEN logs confirm reproduction followed by 1/1 passing; the focused log records 11/11 passing. These results were inspected, not independently rerun.

Retaining all original issue, contract, security, scope and public-seam obligations, I found no additional missing, extra or incorrectly implemented behavior in this delta.

This follow-up was read-only: no edits, builds, tests, runtime jobs, tracker writes, sessions or agents. The complete post-review root suite/cache gate remains pending.

Final review totals: Standards 0 outstanding; Spec 0 outstanding. The original
Spec P2 is resolved; both axes retained all their original obligations. These are
source reviews with inspected behavior evidence, not extra unreported test runs.

## Complete post-review gate and handoff

The complete root **`pnpm test` exited 0**, actual shell session `50082`, after both
review axes and their fixes/follow-ups. Its source was fixed at
`2196b1a74b124b3c5fca1870a209b24dc6365152`; only this final documentation and the
verbatim follow-up reports were recorded afterward. No runtime/test job overlapped
with build-output mutation.

- **341/341 public runtime cases passed**, 29.6 minutes, including all eleven T16
  cases and the full existing callback/grant/refresh/dispatch/recovery regressions.
  Turbo reported 6/6 tasks successful, 5 cached, `29m35.541s`.
- The actual `test:build-cache` phase passed **1/1**, test duration
  `26520.291958ms`, runner `26570.575916ms`, zero failures/cancellations/skips.
  The fresh temporary checkout reported **5 build MISS**, passed its public Owner
  journey, then removed dependencies/build outputs, performed another frozen
  install, reported **5 build HIT**, and passed the Owner journey again.
- The complete command's exit was consumed only after the cache phase finished.
  Log: `/tmp/patchbay-t16-test-full.log`. No final-gate failure was suppressed or
  reclassified; earlier failed harness/check results remain recorded above.
- Path-qualified process inspection found **zero owned runtime/build/test
  candidates** after completion. The explicit audit is retained at
  `/tmp/patchbay-t16-process-audit.json`; all command sessions were consumed and
  both reviewers completed. No owned job remains running.

Ordered implementation commits from the fixed baseline:

1. `6a174dea842a449db980069c3845d97ee7619280` — `feat: guide OAuth app setup and copy public prompts (#25)`.
2. `2196b1a74b124b3c5fca1870a209b24dc6365152` — `fix: tailor OAuth next actions to setup state (#25)`.

The final documentation-only handoff commit preserves all four separate reports,
this complete gate and process audit outcome. Root receives its exact clean HEAD
and ordered commit list. This worker did not push, update tracker/PR state, modify
the primary checkout, assemble a release, perform the old-installation upgrade,
archive the checkout or select another issue. Those remain root responsibilities.
Fixtures and developer QA establish this bounded implementation, not actual
provider accounts, consent, client interoperability or Owner acceptance.

Final documentation verification passed for six Markdown files and 41 local
links/anchors, including preserved source-line references. `git diff --check`
passed. No further application build/test run was needed for this final report-only
commit; application sources remain identical to the fully tested fix checkpoint.


## Root integration and exact-release verification

Root integrated the ordered worker commits as `02736b8`, `c8234cd` and
`8c0d475ad37284d3c5ad30f02e666f70c2ec1e06`. The only full-tree difference from
worker handoff `ae0f23fc0bd630167639acd4f1d4bae416dcef52` was the existing
orchestration ledger. Application, package and release-script trees exactly match
the fully tested source `2196b1a74b124b3c5fca1870a209b24dc6365152`:

- `apps`: `0002e174b75518a703669c7075d0346bb5dac311`.
- `packages`: `94f060a38f46d6381bed79d2db2b42e0e78820c9`.
- `scripts`: `d87e57b19d9de5ca6aeb5c267d521435d017ea1a`.

The complete worker gate log is 66,003 bytes, SHA-256
`092e874196879c99ceda4df6465250642900239af99d44f4e96663d416d75024`.
Root read both original reports and both follow-ups verbatim, and independently
inspected the actual review RED/GREEN and full runtime/cache log. The runtime and
cache timings above are their reported phase times; no independently measured
whole-command wall time is claimed. Both worker and root process audits found
zero owned runtime/build/test candidates before root release work started.

Root sequential frozen installation, build, typecheck and lint passed. Build
reported 5/5 cached in 111ms; typecheck 9/9 cached in 12ms; lint 5/5 cached in
12ms plus a fresh whole-repository Biome check of 232 files in 101ms. The one
warning and two infos predate this issue. Release assembly passed in
77.409468542 seconds. The exact retained artifact is
`release/evidence/t16-2196b1a/patchbay-0.1.0-darwin-arm64.tar.gz`,
**262,105,770 bytes**, SHA-256
`642c4ec0ba7c4df4729cd6dfb9cfe276bc17f6aed4cab106b628426136bb5caa`.
It was copied without overwriting earlier evidence and independently size/hash
checked against the assembled file.

Three public checks ran serially after the complete worker gate and release:

1. All **11 guidance cases passed against the extracted final CLI**, 59.7s
   reported test time, 110.438038459s measured wrapper time. All 1,241 symbolic
   links resolve inside the extraction; private extraction cleanup passed.
2. The retained T15 archive (`t15-c1f4b07`, 261,759,803 bytes, SHA-256
   `57e81c514b4b67836a51212103d48951edc4c32d2f53cf6ef21977553de39673`)
   created two independently credentialed MCP Connections, two groups, three
   browser authorizations, a private consumer profile and an explicitly secured
   OpenAPI Connection before upgrade. Its old and new launchers exercised exact
   Connection/tool identities, fingerprints, security selection, credentials,
   authorization/refresh and complete history through upgrade, server restarts
   and two Owner recoveries. The same consumer profile continued without another
   enrollment: **7 MCP plus 4 OpenAPI intended calls, 0 denied dispatches and
   12 metadata-only history rows**, with no cookies, foreign credentials or
   private payload canaries disclosed. This first-run check passed in
   132.828211083s and used no controlled clock.
3. A separate installation created and authenticated **two same-app independent
   upstream OAuth grants on the actual old T15 CLI**. After upgrade, guidance
   exposed each original callback, public client ID, scopes and resource without
   secrets or issuer/resource requests. The real clock entered the existing
   proactive refresh margin: exactly one refresh per grant produced independently
   rotated tokens. Those replacements survived server restart and Owner recovery;
   the old Owner session was rejected and no consumed refresh token was replayed.
   This public test passed 1/1 in 46.9s (46.6s case time), 149.466796667s measured
   extraction/test/cleanup wrapper time. It imported only public HTTP fixture
   helpers and used extracted old/new CLIs, with no database inspection, internal
   service mocks or production clock hooks. Its grant/refresh counts belong to
   this separate installation and are not combined with the preceding verifier.

Release assembly and all three root public verifiers passed on their first
attempt. Their entire outer driver session `74419` exited 0, all private
extractions were cleaned up, and the final independent root process audit found
zero owned runtime/build/test candidates. Earlier development failures remain
preserved above; these later passes do not erase them.

Root actually viewed both selected final committed QA images again. Desktop is
1280×720, 99,649 bytes, SHA-256
`2dfe924b1b2efd3f4742794b09ba9e7303eccf9cef7eb9bc9b123d860e0d01e6`;
mobile is 390×844, 72,521 bytes, SHA-256
`b8aa659f42775522b22eba1e353ffbefdb7ebab08604601700113f0bcd4eee24`.
These top-of-dialog captures demonstrate wrapping and displayed setup state.
The lower copy/form controls are verified by actual browser interaction and
clipboard equality, rather than being visible in these captures. This remains
developer QA, not subjective Owner acceptance.

Root evidence: `/tmp/patchbay-t16-root-integrated-source.json`,
`/tmp/patchbay-t16-root-checks.json`, `/tmp/patchbay-t16-root-archive.json`,
`/tmp/patchbay-t16-root-public-checks.json`,
`/tmp/patchbay-t16-root-process-audit.json` and
`/tmp/patchbay-t16-root-qa-final-source.json`, with the corresponding
`root-{install,build,types,lint,release,packaged,upgrade,oauth-upgrade}.log` files.
All review reports remain separately preserved verbatim. Provider Catalog
publication/ingestion/application, actual provider accounts and consent, client
interoperability, platform/cloud lifecycle and Owner acceptance retain their
published issues. Parent #1 remains open.


## Published completion and managed cleanup

[Issue #25](https://github.com/christianalares/patchbay/issues/25) is CLOSED with
all three criteria checked, no unchecked criteria and readiness removed. The
[completion comment](https://github.com/christianalares/patchbay/issues/25#issuecomment-6380678399)
and exact body/state/label readback are preserved at
`/tmp/patchbay-25-t16-closed-readback.json`. Draft PR42 remains OPEN, attached and
unmerged; its title/body/head were read back exactly after pushing verification
commit `8ed8dd4c9e19fc8c06367901f796b50c42b65bb1`. Parent #1 remains OPEN.

The assigned managed checkout was archived once after preserving the exact
release, QA, all reports, commits and delivery evidence. Artifact readback
confirms `archived_worktree` ID `01a16c81-c1fd-7a83-8832-dd4c18d9b10d` for
`/Users/christian/.codex/worktrees/t16-oauth-app-setup/patchbay`, and actual
filesystem inspection confirms its checkout is removed. Historical source links
inside verbatim reviews are preserved and checked against the original
`6a174dea842a449db980069c3845d97ee7619280` and follow-up
`2196b1a74b124b3c5fca1870a209b24dc6365152` Git objects. They are not rewritten to
pretend the archived path still exists. T13's earlier queued cleanup remains a
separate unconfirmed exception; it was not retried or manually removed.
