# Raycast iPhone OAuth follow-up

The Owner confirmed on 2026-10-26 that authorization returns to Raycast and the tools load. The retained installation runs the verified extracted release with temporary request diagnostics removed. This completes the reported connection repair; the broader [client acceptance #39](https://github.com/christianalares/patchbay/issues/39) remains open.

Baseline: `d1cab16779c127073b10c67f78ec74cde7940081`. Final application/release source: `fc454deae2de73dd9654cfef063c66e38922872c`. Test-only option correction: `714a340b94d67669ba9f8a3e6d491eb9d511787c`. Later delivery edits are documentation only. The [earlier discovery delivery](raycast-oauth-discovery-delivery.md) preserves its own sources, checks and failed first phone candidate.

## Resulting behavior

- Canonical, origin-root and issuer-appended discovery use the same OAuth-only metadata projection.
- The exact single callback `com.raycast.ios://oauth` is accepted only for public native clients. Shared registration defaults and validation reach both DCR and Owner pre-registration. Consent displays the complete callback and its app-identity warning. [ADR 0021](../adr/0021-raycast-ios-native-callback.md) records the deliberate, narrow departure from MCP's HTTPS/localhost-only callback requirement.
- An unused OIDC `nonce` on the initial authorization GET is removed before the library infers its `/oauth` mount. OAuth state, S256 PKCE, redirect/resource binding and the separate interaction nonce remain enforced. Identity scopes, response types and `claims` remain unavailable; no OpenID service or ID token is introduced.
- If a code/refresh token request omits `resource`, the installed library inherits only the resource bound to that validated credential and Grant. Initial authorization still requires an explicit group resource. Supplied empty, repeated, malformed or different targets fail; no installation/client default group is chosen. The [consumer contract](consumer-oauth-contract.md) records this OAuth compatibility policy and MCP's continuing requirement that clients send the parameter.

Raycast settings: **Dynamic + App Scheme**, callback `com.raycast.ios://oauth`, empty Headers. Enrollment uses the Access Group's Enrollment Password and explicit consent, separately from Owner authority.

## Actual phone evidence

The original HTTPS callback page rendered “Connected” even for an OAuth error. Inspection of Raycast's public callback script showed that the app button receives a link only when a code is present. Arrival at that page did not prove successful enrollment or code issuance; the initial handoff diagnosis was incomplete.

The 22:01 screenshot and finite diagnostics then established `invalid_request: openid scope must be requested when using the nonce parameter`: Raycast iOS 1.5.0 sent an OIDC nonce with OAuth scope `mcp`. After nonce normalization, the phone completed password proof and consent, received a native callback containing a code, then reported `invalid_target` at token exchange. A public native regression reproduced that rejection when `resource` was omitted.

After the final resource repair, actual Raycast traffic on 2026-10-25 at 21:34:11 UTC completed code exchange with HTTP 200 while omitting both token `resource` and `scope`. MCP requests returned 200/202. At 21:38:45 UTC a real refresh also returned 200 with those parameters omitted. The Owner's subsequent confirmation establishes return to the app and tool loading. HTTP status categories alone do not prove a particular upstream tool invocation.

Diagnostics retained only finite endpoint, method, status, client/version, parameter-presence/type and known error categories. They excluded raw URLs/queries, codes, state/nonce values, client IDs, credentials, headers, cookies, request bodies and provider content. The observer is no longer loaded; private evidence files remain local.

## Verification and preserved failures

| Check | Exact source | Result |
| --- | --- | --- |
| Focused public OAuth/security cases | Application identical to `fc454de` | 9 passed, 49.8 seconds |
| Types / lint | `714a340` | 9/9 tasks; 5/5 tasks |
| Immutable candidate package | `fc454de` | 8 passed, 42.9 seconds |
| Frozen whole application run | `fc454de` | **522 passed, 1 failed, 5 skipped**, 38.1 minutes; historical failure preserved |
| Corrected public CLI case, repeated | Application `fc454de`, harness `714a340` | 5 passed, 29.9 seconds |
| Actual cold/fresh-install cached-build regression | `714a340` | 1 passed, 33.5 seconds; five MISS then five HIT tasks |
| Official extracted package: native callback, rejection boundaries, trusted HTTPS | Application `fc454de`, harness `714a340` | 3 passed, 15.6 seconds |
| Independent Standards / Spec reviews | Cumulative `d1cab...714a340` | CLEAR / CLEAR, zero remaining findings |

The whole run's sole failure was the existing CLI OAuth-client removal case returning `COMMAND_FAILED`. The test passed an opaque generated client ID as a separate `--id` argument. A deterministic Node parser probe rejects a leading-hyphen value in that form and accepts `--id=value`; the fixture now uses the latter. The disposed failure's precise ID prefix was not retained, so this explains a reproducible failure mode rather than proving the historical ID. Five corrected public repetitions passed. No application, dependency, build or release input changed. The original whole run is not relabelled green; the focused harness correction and separate cache regression are its follow-up evidence.

Earlier native-only and nonce-only whole runs were deliberately interrupted when real phone failures arrived: respectively 383 passed / 4 skipped / 139 not run, and 190 passed / 2 interrupted / 336 not run. Neither is a completed whole gate. The latter root command returned zero after its cache command despite interrupted application tests; final verification inspects application summaries, not just root exit status.

The final whole run passed both controlled actual Memories scenarios with disposable data. Genuine Bank/real Memories tests were three of its five explicit skips; those earlier safe-read checks passed in the nonce-source package's 12-case selection at `51e0a13`. They are separate evidence, not newly claimed final-source genuine-provider checks. No genuine provider mutation was dispatched.

The [Standards report](reviews/raycast-ios-oauth-standards.md) and [Spec report](reviews/raycast-ios-oauth-spec.md) retain exact reviewed sources and the corrected documentation finding. Controlled native receipt captures the library's final public resume redirect; Chromium does not launch the iPhone app. Actual phone evidence above is separate.

## Retained release and cleanup

The `darwin-arm64` archive uses Node 24.21.0, is **258,645,714 bytes**, and has SHA-256 `ec06c82ff2cc473fda1549b4e49e441ecb8ae5136ea94cd43a69bef61277af0b`. Archive member/link validation and extraction completed. All 71,606 runtime files/symlinks matched the tested candidate except eight explained generated metadata differences: JSON/YAML mapping order, assembly timestamps and the temporary assembly directory. Runtime code/dependency bytes and symlink targets are identical; macOS AppleDouble sidecars are excluded from semantic comparison.

The candidate used a complete verified preceding package with the final complete server build. After the official archive's equivalence check and three public package cases, the retained installation switched to its extracted runtime. All nine preservation-table hashes matched across each upgrade, including a fresh comparison after the phone's new authorization. Bind, canonical origin, durable data, provider credentials, permissions, signing material and service configuration were preserved.

The ordinary detached server intentionally remains running. Temporary diagnostics are removed from its startup. The owned disposable PostgreSQL cluster contained zero non-maintenance databases before shutdown; its exact directory was removed and its port is closed. No service/autostart/reboot or broader client-matrix acceptance is inferred. Actual Raycast upstream invocation, independent revocation/reset, other clients and unattended-consumer restart remain under #39 and the other applicable acceptance issues.
