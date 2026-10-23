# T4 — named remote MCP Connections (#13)

Baseline: `9be0ecdbcfb722bf513766836209b8a0b07d62d5`, verified clean in the assigned isolated worktree. Node `24.21.0`, pnpm `12.6.0`; effective full access, approval never. Read live [#13](https://github.com/christianalares/patchbay/issues/13), parent [#1](https://github.com/christianalares/patchbay/issues/1) and comments, native blockers #11/#6 (closed), the repository guides, D1/D2/D4/D5 and accepted ADRs. Followed the required implement, TDD and code-review skills from the local `ai-skills` checkout. No tracker writes, push, PR, integration or cleanup belong to this worker.

## Delivered slice

Shared Connection services enforce verified Owner authority and input validation behind Start, browser-authenticated Hono routes, and the stopped-server CLI. They create, list, inspect, revision-check edits, probe, and remove named remote MCP Connections. Immutable UUIDs distinguish same-provider Connections and observed upstream tool keys. Target revisions and canonical definition fingerprints distinguish changed definitions; display renames retain identities. Failed/incomplete discovery marks previous observations unavailable. This is Owner probe inventory, not consumer discovery or dispatch.

Initial profiles are no authentication, opaque Bearer, and one fixed named header key. Secrets use AES-256-GCM with fresh nonces and installation/purpose/Connection/target/header/generation binding. There is no reveal API. Blank secret retains an unchanged binding; changed bindings require replacement. A rejected credential is durably blocked until explicitly replaced. Local deletion erases the saved credentials and is not remote revocation.

The CLI takes bounded JSON through explicit `--input-stdin`, requires a current Owner password per command, reserves the shared persisted password-attempt budget before Better Auth's public verifier, and establishes command-local durable Owner ID/generation/epoch authority. It uses the same private installation/key and exclusive lock. It creates no cookie, token or profile. [README](../../README.md#remote-mcp-connections) and `patchbay --help` document the grammar; #22 retains online bearer transport.

The exact MCP client/core `2.3.1` uses pinned modern `2026-07-28` or one explicitly selected supported legacy revision. Discovery has a ten-second deadline, cumulative 4 MiB decoded-response bound, 32 pages and 2,000 tools, repeated-cursor denial, no redirects/retries or incoming header passthrough. Targets require explicit public/internal authority; validated DNS addresses are pinned to the actual request with normal TLS verification. Metadata, link-local, special and mapped addresses are denied, including canonical/expanded AWS IPv6 metadata. Credentials require HTTPS or explicit internal plaintext acceptance.

Schema preparation and canonical fingerprints run in at most two same-process workers with 64 MiB old-generation limits and one-second jobs. The bounded schema profile rejects unsupported keywords/references/cycles/header mirrors and quarantines unsupported/ambiguous tools. Workers receive definitions and non-secret binding metadata, never credentials/database state. This does not implement upstream OAuth, OpenAPI, catalog, Access Groups, consumer invocation, Activity or backup.

The dashboard uses registered Query/mutation/Start factories, shared browser-safe validators, a dedicated TanStack form and container, generated Base UI/Mira primitives, Lucide registry icons and separate pushmodal registries. Failed server submissions retain values, including entered credential secrets. Successful writes close overlays and refresh registered queries; lost Owner authority clears protected content and overlays.

## Public red/green evidence

Tests use the built CLI/server, temporary durable state, public HTTP/Start/browser operations and controlled HTTP fixtures; no database rows or internal mocks are assertions.

- Create/restart tracer: RED `COMMAND_INVALID`; GREEN password-verified stopped CLI create appears under the same ID through authenticated HTTP after restart.
- Independent credentials/probe: RED initial credential profiles rejected; GREEN distinct Bearer/header account markers reach only the selected Connection across stopped CLI and restarted HTTP probes; wrong password sends no traffic.
- Edit/remove: RED absent management route; GREEN retained versus explicitly replaced credentials, stale revision denial, inspect and deletion across CLI/HTTP.
- Browser: RED absent Add Connection action; GREEN retained denied-target name/secret, explicit internal/plaintext save, inspect, real probe, edit/removal, and logged-out replay of the actual Start probe request denied before traffic.
- Metadata: RED internal AWS IPv6 target was saved; GREEN canonical and expanded forms denied before traffic.
- SSE depth: RED a deep multiline event was accepted; GREEN joined event data is checked before SDK parsing.
- Schema quarantine: RED inherited JSON Pointer and credential-header mirror were available; GREEN both are quarantined while a supported sibling remains available.
- Upstream authentication: RED rejection lost its category and could be retried; GREEN safe reconnect category, durable blocked credential and no second upstream request until replacement.

Additional public regressions cover shared browser/CLI limits across restart, running-installation lock denial, no-auth and all selected legacy revisions, public DNS/private/metadata/mapped targets, plaintext and reserved header denial, Origin/consumer-header denial, malformed/redirect/oversize/compressed/cyclic-page failures with zero invocation/retry, stable IDs/fingerprints and changed definitions, deadline/capacity release, bounded held-upstream shutdown, and deletion winning before a later discovery handoff.

The #12 cross-feature recovery regression preserves two Connection IDs/configurations/static account credentials and Owner/installation IDs; every old cookie and password fails after local recovery/restart, while fresh Owner login probes both correct accounts.

## Visual inspection

Actual developer QA inspected [desktop](artifacts/t4-connections-desktop.png) and [mobile](artifacts/t4-connections-mobile.png) screenshots. Stable-state captures show the Connections list and mobile inspection/probe actions with wrapping IDs/URLs and reachable controls. Early animation captures were replaced after inspection. This is not #40 Owner acceptance.

## Checks and reviews

Frozen install, build, typecheck, lint and focused public cases passed during the vertical loops. Final combined checks, archive evidence and the independent committed-source Standards/Spec reports are recorded below after review; no completion is claimed by this checkpoint alone.

Primary component evidence: installed client/core 2.3.1 public types/source were checked for version selection, public `Client.request` paging, timeout/cancellation, transport fetch/header behavior and disabled fallback/reauthorization/reconnection. Public request paging avoids `listTools`' synchronous header scan and provider-text warning path. Consulted [MCP Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http), [Node HTTP](https://nodejs.org/docs/latest-v24.x/api/http.html), [Ajv security](https://ajv.js.org/security.html), and installed [pushmodal Base UI documentation](https://github.com/lindesvard/pushmodal). UI primitives were generated with installed shadcn `4.22.1` official registry.
