# V1 implementation orchestration

The owner requested autonomous implementation of the approved [v1 specification](https://github.com/christianalares/patchbay/issues/1) on 2026-10-23. This session integrates the existing installation work and dispatches one bounded issue worker at a time, following the live native blocker graph and [delivery workflow](../agents/workflow.md). Read-only review agents may run together as required by `code-review`.

Integration branch: `codex/v1-integration`. Starting commit: `5e29a99c358d00c4417745c4fe89d1bb2c8c5182`. The earlier installation branch and [draft PR #41](https://github.com/christianalares/patchbay/pull/41) remain available. Integration and verified issue completion do not imply that changes have merged to `main` or that a release has shipped.

## Execution authority

The orchestrator and a fresh worker probe verified working shell tools with `danger-full-access`, approval policy `never`, and network access enabled. Workers use isolated checkouts and report committed work to the orchestrator for integration and tracker updates. The owner authorized compatible implementation choices without repeated permission questions. Actual external account access, consent, publication destinations, and subjective owner acceptance still require their own evidence.

## Delivery ledger

| Issue | Outcome | Evidence |
| --- | --- | --- |
| [#2](https://github.com/christianalares/patchbay/issues/2) | Closed decision gate | Owner-approved key custody and LaunchAgent lifecycle; [installation contract](installation-contract.md), [ADR 0012](../adr/0012-installation-key-custody-and-lifecycle.md), commit `8631fd8` |
| [#10](https://github.com/christianalares/patchbay/issues/10) | Verified implementation integrated, including state-loss follow-up | [T1 delivery record](t1-delivery.md), original commits `aebb8b1`/`5e29a99`, shutdown follow-up `04f9e91`/`3e90e95`/`3258146`, publication follow-up `f7fd186`/`8f29c04`/`3f84c20`; 22 tests/typecheck/lint/build pass; zero outstanding review findings |
| [#3](https://github.com/christianalares/patchbay/issues/3) | Recorded decision integrated | [Owner access contract](owner-access-contract.md), [ADR 0013](../adr/0013-local-owner-bootstrap-and-separate-management-credentials.md), commit `ba2e3e1`; 21 public verification scenarios and 21 local links checked |
| [#4](https://github.com/christianalares/patchbay/issues/4) | Recorded decision integrated | [Consumer OAuth contract](consumer-oauth-contract.md), [ADR 0014](../adr/0014-group-bound-consumer-oauth.md); isolated component-fit probe passed; four documents and 22 local links checked |
| [#5](https://github.com/christianalares/patchbay/issues/5) | Recorded decision integrated | [Tool policy contract](tool-policy-contract.md), [ADR 0015](../adr/0015-tool-discovery-and-live-dispatch-policy.md); current SDK source/profile checked; five documents and 28 local links checked |
| [#6](https://github.com/christianalares/patchbay/issues/6) | Recorded decision integrated | [Upstream profiles contract](upstream-profiles-contract.md), [ADR 0016](../adr/0016-bounded-upstream-profiles-and-connection-credentials.md), commit `abe6d33`; six documents and 40 local links checked; isolated SDK 2.3.1 component probe passed |
| [#7](https://github.com/christianalares/patchbay/issues/7) | Recorded decision integrated | [Catalog contract](catalog-contract.md), [ADR 0017](../adr/0017-authenticated-catalog-data-and-explicit-connection-updates.md), commit `aefa2d6`; seven documents and 47 local links checked; eight Node crypto primitive checks passed |

The #10 integration recheck reproduced unbounded shutdown with incomplete HTTP headers. The public regression failed before the fix; shutdown now drains for five seconds, terminates remaining connections, and releases ownership after closure. A second test verifies successful draining while ownership remains exclusive. Seven dependency ranges were pinned without upgrades. Fresh actual-checkout reviews found one additional test JSON-validation issue, fixed before completion; both axes have zero outstanding findings. The worker and integration checkout each passed all 18 tests. Integration also passed frozen install, typecheck, lint, and 31 changed-document local links. Earlier archive verification remains historical; release packaging was not rerun for this follow-up.

D3 selects a same-process maintained OAuth issuer with independent group-bound grants. Its component probe exposed and verified the required discovery projection and protected internal group-switch transition. This is component-fit evidence; Patchbay OAuth, durable adapter, browser integration, and real clients remain unimplemented/unverified at this point.

D4 settles three fixed discovery/invocation tools, immutable identities and definition-bound approvals, Owner-established Read-only classification, persistent block precedence, and final-check/immediate-handoff dispatch ordering. No automatic invocation retries are permitted; cancellation cannot undo upstream effects. The contract includes safe forwarding/errors, bounded execution and five-second shutdown integration. This is design evidence, not implemented dispatch.

D5 settles the bounded HTTP MCP/OpenAPI and credential profiles, issuer/account isolation, Owner-bound upstream OAuth, refresh and safe failures. Its SDK probe verifies component fit, including a single invocation attempt, final-fetch policy gating, supported header mirroring, and avoiding synchronous schema compilation. The contract does not establish an implemented adapter or real-provider interoperability.

The #10 publication follow-up first reproduced database loss as a red public-process test. Authenticated private `installation-state.json` now distinguishes incomplete first initialization from an established installation. Missing established databases and ambiguous legacy key-only state fail closed without replacement; matching restoration preserves public identity. Genuine interrupted key/migration/insertion/database publication remains recoverable, valid older database/key pairs upgrade, and unsafe or mismatched metadata is refused. Complete backup work must include this publication metadata alongside the consistent database and key.

The worker passed frozen install, typecheck, lint, build and the final 22-test suite (59.0 seconds). Standards found one minor duplication judgment, fixed and rechecked; Spec found zero gaps and independently passed six focused tests. Both axes have zero outstanding findings. The integration checkout matches the reviewed source exactly, rebuilt and passed typecheck/lint, both loss/legacy tests (5.8 seconds), and three-document/16-local-link checks. Physical power-loss and release packaging were not tested by this follow-up.

D6 settles versioned definition/setup data, an explicitly configured pinned catalog source, automatic compatible additions, durable replay history, cached offline use, separate local definitions and revision-checked Owner application to existing Connections. The default remote source remains visibly unconfigured until real trust information is supplied; a hypothetical official feed is not claimed. Valid signatures confer provenance, not tool classifications or credential/network authority. No catalog implementation or publication is established by the contract/primitive checks.

Current selection: [D7 #8](https://github.com/christianalares/patchbay/issues/8), backup/restore security, after the closed Owner and consumer OAuth decisions. Then settle D8 required provider routes before dependent feature implementation. D7 must include the final publication metadata and catalog trust/replay state in its backup contract, and address whole-state rollback without claiming that an old snapshot retains later revocations.

The orchestrator reads current issue bodies, comments, and native blockers again before selecting each successor. Decision gates close with recorded contracts and evidence. Implementation slices close with verified behavior, checks, and review. Completed work is integrated before another implementation worker starts.

## Acceptance still requiring external evidence

The separate [real-world and owner checks #36–#40](v1-implementation-handoff.md#published-issue-index) remain open until their stated evidence exists. Controlled provider fixtures cannot establish actual provider account eligibility, consent, client interoperability, public reachability, native login/reboot behavior, or owner UX acceptance. Railway publication and deployment also require the environment and publication destination specified by its issue.

The parent specification stays open while any agreed implementation or acceptance remains incomplete. This ledger records implementation progress; the live issue graph is authoritative for blockers and completion state.
