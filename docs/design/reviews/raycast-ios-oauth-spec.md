# Raycast iOS OAuth — Spec

**CLEAR — zero remaining findings** for `d1cab16779c127073b10c67f78ec74cde7940081...714a340b94d67669ba9f8a3e6d491eb9d511787c`, against #39, parent #1, the consumer contract and ADR 0021. Application source is `fc454deae2de73dd9654cfef063c66e38922872c`.

The exact single `com.raycast.ios://oauth` callback is public/native only. Omitted metadata receives native/none defaults; explicit web/confidential registrations, URI variants and mixed lists fail. Both registration entry points pass normalized metadata to the library; consent displays the complete callback and app-identity warning.

The initial authorization GET ignores an unused OIDC nonce before mounted URL inference. Identity requests remain unavailable. At token exchange, omitted resource uses only the validated code/refresh token's original resource; client authentication, PKCE, redirect checks, Grant validity, audience and live authority remain enforced. There is no default group or caller-selected fallback. No bounded runtime requirement is missing and no implementation defect or scope creep was found.

One P3 documentation finding was corrected before the final application checkpoint: the old verification row said absent resources always fail. It now distinguishes mandatory initial authorization resources from permitted token omission, preserving rejection of invalid explicit targets.

The final harness-only option binding preserves the opaque ID, public removal operation and assertions. The historical whole result remains **522 passed / 1 failed / 5 skipped**; deterministic parser behavior and five corrected-case passes support the correction without proving the disposed failure's exact cause or turning that run green.

Independent read-only review by `/root/raycast_ios_spec`; no files changed or tests run. Human confirmation establishes app return and tool loading; broader #39 acceptance remains separate in the [delivery record](../raycast-ios-oauth-delivery.md).
