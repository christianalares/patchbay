# Spec review — dashboard navigation #45

Baseline: `aab060064acc0e71f4b5811a6c06a099e0959a02`.
Command: `git diff aab060064acc0e71f4b5811a6c06a099e0959a02...HEAD`.
Spec: [issue #45](https://github.com/christianalares/patchbay/issues/45).
Independent Spec reviewer; report preserved separately from Standards.

## Original review — `ef87d33`

One Spec finding:

- **[P2] Provider update drafts adopt a newer revision after background
  refresh.** `catalog-update.tsx:128` builds `connectionRevision` from live query
  data while `CatalogUpdateForm` retains dirty input. A concurrent edit followed
  by refetch lets the old draft preview and prepare against the newer revision,
  bypassing stale-draft rejection. This contradicts the dashboard requirement:
  “background success must not silently give a draft newer authority.” Capture
  the draft's original revision, resetting only after an explicit Owner action,
  and cover concurrent edit/refetch/submission.

No additional missing requirements or scope creep found in the frozen source.
Delivery checks and rendered/live verification remain pending.

## Follow-up — `5d2099a`

Spec review **CLEAR** at `5d2099a` against baseline `aab0600`.

The previous finding is resolved: provider update drafts retain their initial
Connection revision and catalog snapshot. The added regression covers concurrent
editing and background refresh, requiring stale submission rejection while
preserving input.

The MCP URL change matches ADR 0019: display and copy use the configured consumer
origin; Owner authorization and request-origin checks remain intact.

No remaining Spec findings or scope creep identified. Test execution, full-suite,
package, and retained-installation gates remain separate pending evidence.

## Final review — `86c782d`

Spec review remains **CLEAR** at `86c782d`.

Empty-state copy now distinguishes absent tool definitions from prior
observations, credential counts reflect saved credentials, and no-auth
Connections have an appropriate explanation and action. The consumer URL rule
matches ADR 0019.

Turbo passes through only the controlled Memories test variables; real-provider
opt-ins remain separate. No additional Spec findings. Pending test and delivery
gates still require their own results; execution results are recorded separately
in the [delivery record](../dashboard-navigation-delivery.md).
