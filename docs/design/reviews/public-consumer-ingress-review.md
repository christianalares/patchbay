# Restricted public consumer ingress review

Reviewed `0a183e5012dda5a2e161b1829029a09c8ccbcc01...d3aa319475c5d53fb1126bfcbd440bde613b20f6` against [#52](https://github.com/christianalares/patchbay/issues/52), the [contract](../public-consumer-ingress-contract.md), root agent instructions and applicable guides. Both reviewers were independent and read-only. Fixes are in `5a20a70bd5a710d0c4ec911930bc77aeba927e32`.

## Standards

Initial report: **1 documented-rule breach, 1 judgment call**.

- **[P3] Duplicated configuration payload type** — `apps/server/src/request-context.d.ts:13` redeclares `{ origin: string; accessGroupId: string }` from `readServerConfiguration().publicIngress`. Data access → Derived types requires deriving subsets with indexed access, `Pick`, or `Omit`. Derive this field from the configuration return type, optionally omitting `port`, so changes cannot leave a second manually maintained shape.
- **Judgment call — Duplicated Code:** `apps/server/runtime/start.ts:1032` and `:1060` repeat the same listener shutdown loop. A local `closeListeners` helper could own `closeAllConnections` plus awaited close, keeping the two startup failure paths synchronized. This is small maintenance duplication, not an identified correctness defect.

No further documented violations or material baseline smells found. The raw-path allowlist, explicit issuer namespaces, scoped public binding, distinct cookie names, and shared live policy checks preserve the reviewed boundaries.

Follow-up report: confirmed both findings resolved in `5a20a70`. `publicConsumer` derives its type from configuration; both startup failure paths use `closeListeners`. **No remaining Standards findings.**

## Spec

**0 findings.** No missing requirement, unrequested behavior or incorrect implementation found in `0a183e5…d3aa319`.

The implementation follows the contract's restricted route boundary, explicit canonical origins, independent protocol records/keys/cookie names, and shared live group policy. Public authorization and resource lookup enforce the configured group; primary token lookup remains in its original namespace. Revocation/reset applies across both namespaces, and changing or removing public configuration makes previous public authority unavailable.

Startup validation, listener cleanup, native service persistence and dashboard URL handling match the approved scope. Full-suite, extracted-release, retained-installation and actual Grok acceptance were pending at review time; the review made no claim that they had passed.

Final counts: Standards **0 unresolved** (one rule breach and one judgment call fixed); Spec **0**.

## Grok registration follow-up

Both independent read-only reviewers checked `e05c2aa66f1885f12f903d9da490e452c6cac641...b7489ed66c1e207a59b9201809579254ba257579` against #52, the updated consumer OAuth contract and applicable guides. Standards: **0 findings**. Spec: **0 findings**.

The shared contract infers native only for explicit public clients with omitted application type and literal HTTP loopback callbacks. Bounded HTTPS logo input is validated and discarded before provider registration. Explicit web/confidential values, foreign HTTP callbacks, unknown metadata, scopes, enrollment and authority checks remain enforced. The public HTTP and full OAuth journeys exercise the accepted metadata and meaningful rejection boundaries. Candidate-package and actual-client acceptance were pending at review time; subsequent package/installation evidence is in the [delivery record](../public-consumer-ingress-delivery.md).
