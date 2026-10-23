# V1 implementation orchestration

The owner requested autonomous implementation of the approved [v1 specification](https://github.com/christianalares/patchbay/issues/1) on 2026-10-23. This session integrates the existing installation work and dispatches one bounded issue worker at a time, following the live native blocker graph and [delivery workflow](../agents/workflow.md). Read-only review agents may run together as required by `code-review`.

Integration branch: `codex/v1-integration`. Starting commit: `5e29a99c358d00c4417745c4fe89d1bb2c8c5182`. The earlier installation branch and [draft PR #41](https://github.com/christianalares/patchbay/pull/41) remain available. Integration and verified issue completion do not imply that changes have merged to `main` or that a release has shipped.

## Execution authority

The orchestrator and a fresh worker probe verified working shell tools with `danger-full-access`, approval policy `never`, and network access enabled. Workers use isolated checkouts and report committed work to the orchestrator for integration and tracker updates. The owner authorized compatible implementation choices without repeated permission questions. Actual external account access, consent, publication destinations, and subjective owner acceptance still require their own evidence.

## Delivery ledger

| Issue | Outcome | Evidence |
| --- | --- | --- |
| [#2](https://github.com/christianalares/patchbay/issues/2) | Closed decision gate | Owner-approved key custody and LaunchAgent lifecycle; [installation contract](installation-contract.md), [ADR 0012](../adr/0012-installation-key-custody-and-lifecycle.md), commit `8631fd8` |
| [#10](https://github.com/christianalares/patchbay/issues/10) | Implemented on the integration branch | [T1 delivery record](t1-delivery.md), commits `aebb8b1` and `5e29a99`; live tracker records final completion evidence |
| [#3](https://github.com/christianalares/patchbay/issues/3) | Recorded decision integrated | [Owner access contract](owner-access-contract.md), [ADR 0013](../adr/0013-local-owner-bootstrap-and-separate-management-credentials.md), commit `ba2e3e1`; 21 public verification scenarios and 21 local links checked |

Current worker: #10 review fixes, isolated checkout from `ba2e3e1`. An integration recheck reproduced unbounded shutdown with an incomplete HTTP request. Fresh actual-checkout reviewers reported one Standards finding (dependency ranges conflict with the accepted pinning rule) and one Spec finding (unbounded shutdown). The full existing suite passed 16/16 on rerun after one intermittent browser shutdown timeout; those results do not establish the pending fix.

The orchestrator reads current issue bodies, comments, and native blockers again before selecting each successor. Decision gates close with recorded contracts and evidence. Implementation slices close with verified behavior, checks, and review. Completed work is integrated before another implementation worker starts.

## Acceptance still requiring external evidence

The separate [real-world and owner checks #36–#40](v1-implementation-handoff.md#published-issue-index) remain open until their stated evidence exists. Controlled provider fixtures cannot establish actual provider account eligibility, consent, client interoperability, public reachability, native login/reboot behavior, or owner UX acceptance. Railway publication and deployment also require the environment and publication destination specified by its issue.

The parent specification stays open while any agreed implementation or acceptance remains incomplete. This ledger records implementation progress; the live issue graph is authoritative for blockers and completion state.
