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

Verification is being completed. The first test failed against the original
bearer-token default, then the basic two-account browser flow passed. An expanded
focused attempt passed 10 cases and failed two test expectations: OAuth invalid
setup uses the established HTTP 503 mapping, and the retained static guidance
now has provider revision 2. Those expectations were corrected; final results
and review evidence follow below. These fixtures do not close actual Notion
workspace/tool compatibility or restricted-group acceptance in H2.
