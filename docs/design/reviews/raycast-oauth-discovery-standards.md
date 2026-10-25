# Standards review — Raycast OAuth discovery

Fixed baseline: `d53f3ed7d7bca2a107c40eeedbd1b60ad213bede`.
Final reviewed source: `3e42f24aa736c345beacb1ae249460e81e1a6fec`.
Independent read-only Standards reviewer; no edits, builds or tests performed.

## First checkpoint — `39a00d4`

**CLEAR**: no hard documented-standard violations or actionable smell heuristics.
The root alias reused the transport-owned metadata projection, canonical-origin
and HTTPS gate, and method restrictions. This bounded review did not establish
actual Raycast iPhone interoperability.

## Cumulative and delta follow-up — `3e42f24`

**Standards: CLEAR**. Reviewed cumulatively against `d53f3ed` and separately
against `39a00d4`. Hard documented-standard violations: none. Smell heuristics:
none actionable.

The shared `isConsumerIssuerMetadata` predicate gives the exact supported paths
one owner and avoids divergent routing decisions between the Node dispatcher
and fetch adapter. Delegation preserves the existing metadata projection and
its canonical-host, HTTPS and method checks. This follows the thin-adapter and
focused-responsibility rules in `docs/agents/architecture.md` and
`code-style.md`.

The expanded public HTTP tests exercise both compatibility paths,
canonical-document equality, unchanged protected-resource authority, HEAD/POST
behavior, default HTTPS rejection and trusted-proxy origin preservation. The
authoritative contract records the appended compatibility path without
broadening issuer, credential or identity authority.

Actual iPhone Raycast interoperability remained pending at review time.
Execution and actual-client evidence are separate in the delivery record.
