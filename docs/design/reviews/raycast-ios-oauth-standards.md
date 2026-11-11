# Raycast iOS OAuth — Standards

**CLEAR — zero findings** for `d1cab16779c127073b10c67f78ec74cde7940081...714a340b94d67669ba9f8a3e6d491eb9d511787c`, including separate reviews of the nonce/resource deltas and the final test-only correction. Application source is `fc454deae2de73dd9654cfef063c66e38922872c`.

No documented-standard violations or actionable smell findings. Registration defaults/validation remain centralized in browser-safe contracts and reach the library through the protocol adapter. ADR 0021 and the consumer contract record the exact callback exception and its conformance limit.

OIDC nonce normalization belongs before the library's mounted URL inference. Resource omission delegates to the validated credential's resource; it never selects an Access Group. The durable protocol store still requires an active bound Client Authorization. Initial explicit resources, supplied token targets, PKCE, OAuth-only scopes, consent and interaction nonce checks remain intact. No identity or audience weakening was found.

The final `--id=value` test correction preserves the opaque ID and the same public operation/assertions, including values beginning with a hyphen. Production inputs are unchanged. Focused verification is appropriate for the test-only correction; preserve the historical full-suite failure rather than claiming it passed.

Independent read-only review by `/root/raycast_ios_standards`; no files changed, builds run or tests executed by the reviewer. The [delivery record](../raycast-ios-oauth-delivery.md) distinguishes automated checks, the original failure, actual phone evidence and remaining acceptance.
