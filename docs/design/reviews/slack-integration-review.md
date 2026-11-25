# Slack integration review — #50

Baseline: `997a602c64b40b95c5ac5ba3a596dcac55baf9ef`.
Implementation: `d4b0ab07c4796757d313b1113440c3bd47c33f4b`.
Test corrections: `3b2db792ea925c9b00a8e0a1cebf50e7eda8634b` and
`933b0cae31a12388317159a0a0cdf6e157c633d3`.
Independent read-only reviewers performed both axes, including separate
follow-ups for each test-only correction. They ran no builds or suites.

## Standards

No actionable Standards findings in `997a602…d4b0ab0`.

The changes preserve shared backend validation, catalog-pinned OAuth setup,
per-Connection credentials, safe public projections, and the existing form/query
conventions. No baseline code smell was strong enough to warrant a change.

No Standards findings in `d4b0ab0…3b2db79`. The sole change adds `slack` to the
existing bundled-provider expectation, matching the new catalog entry.

No Standards findings in `3b2db79…933b0ca`. The larger aggregate timeouts retain
the individual readiness bounds. The calibrated recovery write limit has an
explanatory comment, and the test still checks failure plus preservation of
previous credentials and sessions. No actionable heuristic smell was found.

## Spec

No Spec findings against checkpoint `d4b0ab0` and issue #50.

The implementation matches the approved slice: bundled Slack hosted MCP,
operator-owned app credentials, user OAuth, explicit grant confirmation,
independently pinned resource origin, top-level/nested user-token normalization
on exchange and refresh, and existing Connection isolation and Access Group
policies. Bot-only, unsuccessful and malformed-scope grants fail safely.

Official Slack documentation supports the configured endpoints, app eligibility,
user scopes and top-level token with nested scope evidence. Installed SDK 2.3.1
preserves an existing refresh token when Slack omits its replacement. Real Slack
app approval, consent and intended-account compatibility remain explicitly
unverified, as permitted by #50; controlled fixtures do not establish those
prerequisites.

No Spec findings for the bundled-provider expectation correction. It matches
#50's bundled Connection requirement and keeps exact identity/origin-count
assertions intact.

No Spec findings for the two harness corrections. Both changes preserve the
approved public verification seam. Aggregate 90-second limits retain individual
command/readiness bounds. The calibrated limit permits startup while making the
recovery transaction encounter the intended fault. Assertions still require
failed recovery, preservation of the original password/session, rejection of
the uncommitted password, and successful recovery/revocation on retry.

Production source is unchanged. Recording the failed full run separately from
the two corrected passing cases follows the workflow's allowance for affected
checks after test-only fixture corrections.

Standards: zero findings. Spec: zero findings.
