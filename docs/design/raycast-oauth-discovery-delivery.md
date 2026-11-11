# Raycast iPhone OAuth discovery repair

Follow-up: the [iPhone OAuth delivery](raycast-ios-oauth-delivery.md) records the
subsequent native callback, nonce and token-resource repairs, verified app return
and tool loading, and current **Dynamic + App Scheme** settings. The evidence
below preserves the earlier discovery-only delivery.

Raycast for iOS 1.5.0 reached Patchbay's protected-resource metadata, then failed
to fetch authorization-server metadata. Its issuer-relative request to
`/oauth/.well-known/oauth-authorization-server` entered the library dispatcher,
which stripped `/oauth` and rejected the remaining path with 404. The root
legacy discovery path independently returned an HTML-only 406 response.

The shared metadata-path predicate now delegates canonical and compatibility
discovery before library OAuth dispatch. All three URLs serve the same
OAuth-only projection and retain the configured `/oauth` issuer, exact group
resource audiences, canonical-host and HTTPS checks, and GET/HEAD restrictions.
Raw OIDC/identity routes and callback validation are unchanged. The authoritative
[consumer OAuth contract](consumer-oauth-contract.md) records the exact paths.

This is a bounded repair within [client acceptance #39](https://github.com/christianalares/patchbay/issues/39).
Baseline: `d53f3ed7d7bca2a107c40eeedbd1b60ad213bede`.
Reviewed, packaged and whole-tested source:
`3e42f24aa736c345beacb1ae249460e81e1a6fec`. Subsequent delivery changes are
documentation only.

## Reproduction and actual-client limits

The Owner confirmed Dynamic OAuth, an HTTPS Raycast callback and empty custom
headers. Safari on the same iPhone successfully reached installation readiness.
Temporary diagnostics recorded only endpoint categories, method, response
status, client family and Raycast version; no query parameters, credentials,
cookies, payloads or financial/knowledge contents were logged.

The first candidate, `39a00d4`, repaired root discovery and passed 32 consumer
OAuth cases and nine extracted-package cases. The actual phone still failed.
Its successful resource-metadata request and subsequent 404, together with the
Node dispatcher's URL rewrite and a direct public reproduction, identified the
issuer-appended path. The extended regression reproduced that 404 before the
dispatcher fix and passed afterward. Preserve that failed client attempt rather
than treating the first candidate's automated checks as actual interoperability.

At this discovery delivery, operator-side probes returned 200 and identical JSON
at the canonical, root and issuer-appended URLs. No phone retry had yet been
received, so actual iPhone OAuth, consent and tool use were unverified. The next
attempt then used Dynamic OAuth, HTTPS callback and empty headers; the follow-up
above supersedes those settings and records the later actual result. Keep #39
open for its complete client, independent-revocation/reset and unattended-consumer
matrix.

The [official historical MCP profile](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2025-03-26/basic/authorization.mdx#authorization-base-url)
explains root discovery compatibility; the issuer-appended alias addresses the
observed Raycast behavior without changing the advertised issuer.

## Exact-source verification

| Check | Source | Result |
| --- | --- | --- |
| Public compatibility regression | `d53f3ed` → `39a00d4` → `3e42f24` | Root RED 406; appended RED 404; both GREEN |
| Five affected OAuth cases | `3e42f24` | 5/5, 26.9s |
| `pnpm typecheck` / `pnpm lint` | `3e42f24` | 9/9 / 5/5 tasks |
| Frozen `pnpm test` application suite | `3e42f24` | 521 passed, 0 failed, 5 expected skips; 37m54.045s; 6/6 Turbo tasks |
| Chained actual cache regression | `3e42f24` | 1/1, 32.7s; five cold MISS and five fresh-install HIT tasks, public Owner journeys in both |
| Extracted-package cases | `3e42f24` | 10/10, 37.9s; no skips |

The whole run includes all 32 consumer OAuth cases, both controlled actual
Memories-server scenarios and genuine pre-scope/T22 launcher restores. Its skips
are Docker Compose prerequisites, an unsupported-platform native case and three
real-provider opt-ins. Those three opt-ins passed against the extracted package:
both Bank Data credential orders and the exact saved Memories write credential
permit Selected reads and enforce policy denials. No genuine provider mutation
was dispatched. Controlled CRUD uses disposable data only.

The package selections cover compatibility discovery, HTTPS disablement, trusted
proxy behavior, the official OAuth client, rejection of identity/remote-metadata
profiles, both controlled Memories scenarios and all three real-provider cases.
There was one frozen final whole run, with no competing builds or source edits.

Independent [Standards](reviews/raycast-oauth-discovery-standards.md) and
[Spec](reviews/raycast-oauth-discovery-spec.md) reviews are CLEAR at `3e42f24`,
with zero remaining findings. Original expected RED outputs and the first
candidate's checks remain separate from final-source results.

## Retained installation and cleanup

The `darwin-arm64` archive uses Node 24.21.0, is **258,642,547 bytes**, and has
SHA-256 `cb338f900cb1b6928b028e5111ead6252647dd3c3ab394a7e342affa7c1f6d8b`.
All 1,241 extracted symlinks exist and resolve inside the package.

An early archive copy started before assembly completed and was rejected as
truncated. It never supplied a runtime or manifest. After assembly exited zero,
a fresh copy extracted and passed all ten package cases; the rejected copy was
removed, with its failure record preserved locally. This was an orchestration
ordering mistake, not a failed application test.

The retained installation runs the exact verified extracted runtime in a
detached process, parent PID 1 and independent process group. Bind, consumer
origin, data directory and service configuration remain unchanged. All nine
preservation-table hashes match across each upgrade and the final restart.
Bank Data remains ready with ten tools and both credential scopes; Memories
remains ready with eleven tools. Both retain protocol `2025-11-25`.

The final ordinary restart removed the temporary diagnostic preload and
rechecked all three discovery URLs. The disposable PostgreSQL cluster had zero
fixture databases before shutdown; its exact owned directory was removed and
its port is closed. No background diagnostic, test server or database remains.
The retained Patchbay server intentionally continues running. Broader #1, #39
and #40 acceptance remains open.
