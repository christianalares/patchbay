# Restricted public consumer ingress

Historical design. [ADR 0039](../adr/0039-retire-sqlite.md) retired this installation-level capability.

The Owner approved [#52](https://github.com/christianalares/patchbay/issues/52) on 2026-11-07: expose one Access Group to a hosted Grok Bot while keeping existing private consumers and administration usable. Baseline: `0a183e5012dda5a2e161b1829029a09c8ccbcc01`. This extends the [consumer contract](consumer-oauth-contract.md) through [ADR 0024](../adr/0024-restricted-public-consumer-ingress.md).

This contract covers Owner installations. Collaborative installations use the [collaborative OAuth MCP resource](collaborative-pilot-contract.md#human-mcp-client-callbacks).

## Configuration and boundaries

An optional `--public-origin HTTPS_ORIGIN --public-access-group UUID --public-port PORT` configures a second listener bound only to `127.0.0.1`, in the existing application process and durable installation. All three options are required together. The public origin must be HTTPS, distinct from the primary origin, and contain no credentials, path, query or fragment. The public port must differ from the private listener's port. The configured Access Group must exist before serving. Native service installation preserves these flags. No public listener exists by default; the operator supplies TLS and internet exposure.

The public listener mounts only the selected group's exact `/mcp/UUID` and protected-resource metadata, the supported consumer issuer metadata routes, the existing supported OAuth routes, and `/assets/consumer.js` plus `/assets/consumer.css`. Every other path is 404, including health, installation status, Owner login/dashboard/API, other groups and generic static files. It validates the exact public Host before processing allowed requests and rejects duplicate/malformed Host, encoded/normalized path ambiguity and caller-supplied forwarding aliases. The public route boundary is independent of a caller's credentials and cannot select the private listener using a Host or forwarded header. The primary listener must not accidentally serve the public issuer or public authority.

Funnel forwards public HTTPS to this restricted loopback listener, rather than to the full private listener. It is operator infrastructure, not a product dependency or an automatic action during server startup. Enabling a public listener does not grant any consumer access.

## OAuth and shared policy

Reuse the existing maintained OAuth provider and interaction flow. Each configured origin has one exact issuer and group resource namespace, independent protocol records/keys and separate consumer cookie names. The primary namespace and cookie names remain unchanged. The public namespace accepts only the configured group; wrong-group authorization and cross-origin token/resource/registration reuse fail. Runtime configuration supplies origins; request headers never create issuers or aliases. This deliberately replaces the one-issuer-per-installation restriction with one issuer per explicitly configured ingress, without accepting arbitrary hosts.

Enrollment Passwords, Access Group generations and Client Authorization records remain installation-owned. Both ingresses share the same mutation coordinator, current group policies, restore fences and revocation checks. Owner revocation/reset/deletion applies across both namespaces. Dashboard authorization listings and revocation include public authorizations; registration management includes both configured namespaces. Removing a public group from configuration disables its existing public authority. Restart preserves permitted authority and exact resources; backup restore retains the existing fresh-authority rules. No token rewriting, credential forwarding between issuers, automatic grants or parallel installation replica is introduced.

## Verification and activation

Use the established public seam: temporary installations, normal CLI/HTTP/MCP/browser operations and controlled upstreams, with the existing trusted HTTPS proxy for TLS. First demonstrate failure before implementation, then cover allowed OAuth and actual MCP tool use, continuing access across restart, concurrent private/public use, wrong-group and cross-issuer denial, encoded-path/Host/forwarding bypasses, credential-independent blocked routes, live policy and Owner revocation, and invalid configuration/occupied-port startup cleanup. Verify the native service preserves the options and the extracted release retains private authority when public ingress is enabled.

Run repository type/build/lint and one final full suite, then independent Standards and Spec reviews. Preserve exact source/results and any failures. Test the installation privately before enabling only the approved Funnel mapping. Actual Grok registration, authorization and read-only tool use remain separate acceptance and may require human browser consent. No real provider mutation is a verification step.
