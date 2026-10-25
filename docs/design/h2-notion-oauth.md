# Notion browser sign-in correction

Owner request, 2026-10-25, H2 [#37](https://github.com/christianalares/patchbay/issues/37)
and H5 [#40](https://github.com/christianalares/patchbay/issues/40): adding another
Notion Connection must open Notion consent and return to Patchbay without asking
for a manually provisioned token. Baseline:
`51518ad176dfbe85dcf53694e3e77a42c79c1fcb`.

The bundled Notion definition advances to revision 2 with hosted MCP as its
primary setup. It registers an independent public OAuth client during the
Owner's sign-in action and uses the existing S256, browser/session/state-bound
callback, staged confirmation, encrypted grant storage and refresh runtime.
Existing applied token Connections retain their snapshots; the old manual REST
recipe remains an explicit CLI/custom-app alternative. The authoritative route
and network rules are updated in the [provider](provider-routes-contract.md) and
[upstream](upstream-profiles-contract.md) contracts.

Official [Notion guidance](https://developers.notion.com/guides/mcp/build-mcp-client)
and live public metadata were checked on 2026-10-25. The authorization-server
metadata advertises DCR, S256, `none` client authentication, refresh and issuer
parameters. Protected-resource metadata at
`https://mcp.notion.com/.well-known/oauth-protected-resource/mcp` names the exact
`https://mcp.notion.com/mcp` resource; root metadata instead names the origin.
No real client registration, provider consent or account access was performed
during research.

The public browser/management test uses an explicitly imported Owner fork of the
release recipe with only its destinations changed to a controlled upstream.
It verifies the no-token consent/return journey for two Connections, separate
registration IDs, state and tokens, a denied second registration followed by
retry without a duplicate Connection or loss of the first grant, rejected
replacement of pinned resource metadata, and absence of Owner cookies from
backend requests. Existing token journeys remain covered through the retained
manual recipe.

## Verification and review

Production source is committed through
`eaac2b3f139d2f67641022cc3381e956b6e0eb5b`. Type checks, lint and build pass on
that source. Both independent reviewers had full checkout access: Standards
reported a duplicated capability predicate, replaced by the shared browser-safe
helper; Spec found missing manual recovery for a separate internal issuer,
resolved by the collapsed advanced setup and its browser regression. Both
follow-up reviews report zero remaining findings.

The first test failed against the original bearer-token default, then the basic
two-account browser flow passed. An expanded focused attempt passed 10 cases and
failed two test expectations: OAuth invalid setup uses the established HTTP 503
mapping, and retained static guidance now has provider revision 2. Corrected
Notion tests passed 11/11; final review-source OAuth/recovery tests passed 2/2 in
20.9 seconds. These fixtures do not close actual Notion workspace/tool
compatibility or restricted-group acceptance in H2.

A full `pnpm test` started on `eaac2b3`, but another authorized chat integrated
host-access changes as `b512af2` and rebuilt the shared checkout during that run.
It was stopped after coordination: 274 passed, 4 failed, 2 interrupted, 1 skipped,
224 did not run (20.1 minutes). This is mixed-source evidence, not a completed
whole-suite result. One failure expected the removed Notion token field; two
TLS proxy assertions failed before token flow; one old origin-rejection test
waited for a command that the host change now permits. The cache gate still ran
after interruption and passed 1/1 in 32.6 seconds, with actual five-MISS/cold and
five-HIT/fresh-install Owner journeys on the integrated source. The command's
eventual zero exit status does not turn the interrupted suite into a pass.

The obsolete form test now enters the Connection name before revoking Owner
authority and retains its protected-content/login-redirect assertions. This
test-only correction is `259d2781486cfa8dce4d5aab7a3e7287df3a1f6f`. On the
combined host/Notion application, all five focused cases pass together in 27.0
seconds: the corrected revocation case, both TLS proxy cases, and both Notion
OAuth/recovery journeys. Raw local logs are
`/tmp/patchbay-notion-combined-focused.log` and `/tmp/patchbay-notion-full.log`.
The CLI/test type check and affected-file lint pass after the correction;
delivery-record links and `git diff --check` also pass.

With the user's explicit cross-chat coordination approval, the host-access chat
owns one final full run on the combined frozen source in its isolated worktree,
including this test correction and its own review fixes. Its
[delivery record](request-scoped-owner-origin-delivery.md) owns that later
combined result. No additional shared-checkout build or runtime restart belongs
to this handoff.

## Running installation

The existing foreground installation was restarted with the updated Notion
code and the same durable data directory; its configured HTTPS readiness
endpoint returned ready. The host-access chat subsequently updated that same
installation for its authorized localhost behavior. Browser-client navigation
to the tailnet URL was blocked during read-only visual verification. No real
Notion account was selected or authorized by this implementation session; the
Owner completes consent in their browser. No issue closure, push, release or
real-account acceptance is claimed.
