# Spec review — Raycast OAuth discovery

Fixed baseline: `d53f3ed7d7bca2a107c40eeedbd1b60ad213bede`.
Final reviewed source: `3e42f24aa736c345beacb1ae249460e81e1a6fec`.
Originating request: the Owner's actual iPhone Raycast metadata failure, within
[client acceptance #39](https://github.com/christianalares/patchbay/issues/39).
Independent read-only Spec reviewer; no edits, builds or tests performed.

## First checkpoint — `39a00d4`

**CLEAR for the bounded root discovery fix**, without claiming complete #39
acceptance. The historical MCP profile places metadata at the origin's root
discovery path. Phone reachability and automated regression evidence did not
prove that Raycast completed OAuth or tool use.

## Cumulative and delta follow-up — `3e42f24`

**Spec: CLEAR**. Reviewed the cumulative change from `d53f3ed` and the delta from
`39a00d4`; no required corrections found.

The added issuer-relative alias addresses Raycast's observed request to
`/oauth/.well-known/oauth-authorization-server`. Delegating that exact path
before library dispatch avoids stripping `/oauth` and serves the existing
projection. All three paths retain the canonical issuer, resource audiences,
HTTPS/Host checks and OAuth profile. Raw OIDC/identity endpoints remain
unavailable. This fits the contract's requirement for metadata “projected from
the library's actual endpoints/capabilities to the allowed OAuth profile.”

Tests cover matching documents, GET/HEAD/POST behavior, disabled HTTP and
trusted-proxy spoofing. No unrelated authorization or callback changes appear.

Actual acceptance remained pending at review time. #39 requires clients to
“demonstrate real OAuth/tool use and independent authorization/revocation/reset
behavior.” The previous candidate's failed Raycast result must remain recorded;
this candidate needs another actual iPhone attempt. Keep #39 open without
claiming successful Raycast interoperability from automated coverage.
