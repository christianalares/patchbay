# Slack browser-session review — #51

Initial review: `c74bd5eed803fea1851e30bfa9abb858fdc57890...e04f204`.
Follow-up: `e04f204...82b23562786c20a65aead2c630b398cef60ae7e1`.
Both agents reviewed read-only, independently, against issue #51, the
[browser-session contract](../slack-browser-session-contract.md) and repository
standards. Neither ran builds/tests or changed files.

## Standards

Initial findings:

- **P2 — Operation mapping missing from fingerprints.** `slack-session.ts`
  prepared only tool definitions while the method lived outside them. The tool
  policy contract requires the resolved adapter operation mapping in the manifest.
- **P2 — Encoded credentials missed by redaction.** Requests percent-encode the
  cookie; removing only its raw form could expose an echoed wire representation.
- **P3 — Copied UI payload types.** Profile and Connection props copied query
  fields instead of deriving subsets from `QueryOutput`.
- **Judgement call — Possible duplication.** Origin checks were repeated between
  the file reader and native adapter, with divergent loopback fixture choices.

Follow-up: all findings resolved at `82b2356`. Fingerprints include the Slack
method, transport version and consumed defaults; raw and encoded values are
scrubbed and echoed by the fixture; UI props derive from registered query
outputs; both paths use one origin validator. Restore authenticates ciphertext
and principal binding behind Owner review/test. Native startup propagates the
configured SlackCLI path. No new actionable Standards findings.

## Spec

Initial findings:

- **P1 — Backups with Slack sessions could not restore.** Restore authenticated
  only OAuth/bearer/header credentials and rejected the new encrypted session.
  The contract requires restoration behind independent review and bounded testing.
- **P2 — Encoded cookie could escape redaction.** The contract requires removing
  credentials from provider results, including the representation sent on the wire.
- **P3 — Refresh could retain the selected profile.** A key based only on the
  store revision did not reset selection when an explicit refresh returned the
  same revision, contrary to the documented discard behavior.

Follow-up: all three findings resolved at `82b2356`. Restore authenticates the
adapter-specific ciphertext, verifies the workspace/user packet, and retains
Owner review/test gates; a public archive journey covers this. Results scrub
raw and encoded tokens/cookies. Every explicit refresh advances the form key.
Service-path propagation and fingerprint metadata remain within scope. No new
blocker found. No retry/fallback or live authorization defect was found.

An additional focused question confirmed that an Owner explicitly converting a
Connection to another adapter with replacement credentials is outside Slack
same-principal reconnect and follows the existing Owner-edit policy. Slack
credentials cannot follow that conversion to another target; no conversion
prohibition was added.

Final: **0 unresolved Standards findings; 0 unresolved Spec findings**. Initial
counts were three documented Standards findings plus one heuristic, and three
Spec findings. Verification is recorded in the
[delivery outcome](../slack-browser-session-delivery.md).
