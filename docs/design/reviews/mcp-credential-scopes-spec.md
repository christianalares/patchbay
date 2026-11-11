# Spec review — named MCP credential scopes

Independent agent: `/root/ticket_43/review_spec_43`.
Fixed baseline: `c4973c9e42a75dd59d32f4dfadf7cfdf986ab7d5`.
Spec: GitHub [#43](https://github.com/christianalares/patchbay/issues/43) and its accepted credential-scope contract.

Re-reviewed `ccaf6de…a0f0f0d` against the original `c4973c9…` baseline. **No new actionable Spec findings.**

All three earlier findings are resolved:

- Rejected secondary scopes carry their identity through subsequent discovery failures.
- Unchanged Selected approvals retain their fingerprints and observation revisions.
- Dashboard replacement preserves header credentials and their header names.

The new consolidation behavior matches the updated contract: policy is recomputed atomically from current effective permissions; deterministic merged routes must already be authorized; incompatible overlap routes reject without mutation; affected groups explicitly freeze into Selected tools. Source retirement, group revision changes and Connection revision checks prevent stale dispatch.

Cumulative discovery limits, shared admission and shutdown cancellation also cover consolidation. The opt-in real-provider harness uses public management/consumer operations for assertions and restricts real calls to reads.

**Remaining acceptance evidence at review time:** successful retained-installation consolidation, actual real Bank Data reads/denials, and final full-suite results. These remain verification requirements, not defects established by this read-only review.

## Test-only follow-up

Confirmed `a0f0f0d…b7ebda2` changes only the opt-in real Bank Data test.

Both credential orders exercise public discovery, persisted routing, safe reads, mutation denial and live grant removal. No new Spec findings; production review remains clear. Final full-suite gate remains outstanding at review time.

## Restore compatibility follow-up

Reviewed `b7ebda23…5565432`. **No actionable Spec findings.**

The compatibility fix retains exact release-schema/history checks and validates historical credentials before migration. Raw rows pass strict boolean decoding, bounded JSON parsing and the existing credential/profile/AEAD checks. Supporting heads 21 and 22 alongside current restores the intended upgrade paths.

Fixture edits correctly exclude read-only summary fields from strict edit inputs. The malformed MCP fixture again tests the original non-object root rejection; meaningful regex coverage remains elsewhere.

The retained-release tests add public restore verification without private installation fixtures. Final affected-file and full-suite results remain outstanding at review time.
