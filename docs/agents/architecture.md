# Architecture and structure

## Shared services and thin adapters

Patchbay has one deployable server. TanStack Start serves the dashboard; Hono exposes the management API for remote CLI/API callers; the MCP adapter exposes consumer tools. All three call the same backend services. Start server functions call those services directly in process; there is no required HTTP round trip through Hono. See [ADR 0010](../adr/0010-shared-services-behind-transport-adapters.md).

Backend services own business operations, input validation, and permission enforcement. Transport adapters verify their incoming authentication, establish a trusted request context, invoke services, and translate results/errors into the appropriate protocol. Keep HTTP, Start, and MCP response types out of shared business logic.

Services must enforce permissions regardless of the entry point. Establish the Access Group from a verified Client Authorization, not a caller-supplied group ID. The [tool policy contract](../design/tool-policy-contract.md) is authoritative for discovery, identity/fingerprints, classification and policy precedence, the live dispatch/revocation boundary, result/error forwarding, and cancellation. Dashboard visibility and tool-list filtering do not replace its dispatch checks.

Administrative operations require owner authority. Access Group enrollment grants consumer access, not dashboard administration. The local and remote CLI use the same operations and policy rules as the dashboard, with authentication appropriate to the entry point.

The [owner access contract](../design/owner-access-contract.md) is authoritative for bootstrap, sessions, local recovery, Management Credentials, and management origin/proxy/CSRF behavior.

The [Owner public consumer contract](../design/public-consumer-ingress-contract.md) defines the optional Access Group listener and its separate OAuth namespace. The [collaborative Bot ingress contract](../design/collaborative-pilot-contract.md#grok-bot-ingress) defines the optional Bot-only MCP listener. Each shares its installation and services. Internet exposure remains operator infrastructure.

The [consumer OAuth contract](../design/consumer-oauth-contract.md) is authoritative for group resource URLs, enrollment, consumer protocol/browser binding, continuing-delegation consent, credential continuity, and revocation. Consumer and Owner authority remain separate at every entry point.

Keep upstream credentials and provider-specific transport details behind the backend boundary. Provider definitions are versioned data consumed by supported adapters; catalog updates must not introduce arbitrary downloaded executable code.

The [catalog contract](../design/catalog-contract.md) is authoritative for definition/setup formats, source trust and replay protection, compatibility, refresh/offline behavior, local definitions, setup guidance and revision-checked Owner application to existing Connections.

The [upstream profiles contract](../design/upstream-profiles-contract.md) is authoritative for supported MCP/OpenAPI features, per-Connection credentials, upstream OAuth completion, network authority, bounded schema work, and the adapter's final outbound handoff.

The [required provider routes contract](../design/provider-routes-contract.md) selects Notion's hosted MCP OAuth default, the retained manual Notion REST setup, and the bounded Google REST definitions, with their app/resource prerequisites and separate fixture/real-account evidence. Catalog presence does not establish account eligibility or consent.

The [Slack Web API contract](../design/slack-web-api-contract.md) selects the default user-only OAuth read projection and its app/distribution prerequisites. The alternate [Slack browser-session contract](../design/slack-browser-session-contract.md) owns selected SlackCLI import, session custody, fixed tools and reconnect behavior. Its [local login handoff](../design/slack-local-login-contract.md) keeps optional client-side capture separate from Owner and consumer authority.

## Organize by responsibility

Use pnpm workspaces with Turborepo for build, type, lint, and test orchestration. The accepted initial boundaries are server and CLI applications, shared backend services, and browser-safe contracts. Extract a small utility library when code such as `tryCatch` has concrete consumers across packages. See [ADR 0011](../adr/0011-pnpm-workspaces-and-turborepo.md).

Keep workspace dependencies linked (`injectWorkspacePackages: false`). Turbo restores build outputs on cache hits without running package build scripts, so script-triggered synchronization of injected copies cannot establish runtime correctness. The pinned pnpm supports ordinary linked workspaces in `deploy`; release assembly uses that default implementation. The root test command verifies a public Owner journey after both a cold build and a fresh frozen install whose builds all restore from cache. See [pnpm deploy](https://pnpm.io/cli/deploy), [pnpm 12.2 release notes](https://github.com/pnpm/pnpm/releases/tag/v12.2.0), and [Turbo caching](https://turborepo.dev/docs/crafting-your-repository/caching).

- Use `apps/` for executable/deployable programs and `packages/` for imported libraries when those boundaries exist. A folder boundary does not imply another deployed service.
- Treat application packages as entry points; share libraries rather than importing one application from another. Keep browser-safe contract exports separate from server-only implementations.
- Group business operations by domain capability, such as connections or Access Groups. Keep adapters thin and dependencies directed toward shared services and contracts.
- Extract a package when it has a clear owner and consumer boundary. Avoid a package per feature or speculative abstraction before a concrete need appears.
- Name files and folders with stable kebab-case capability or role names. Use framework-required names for routes and generated files.
- Keep domain logic out of generic utility folders. Small local helpers belong near the code they serve; shared helpers need a specific responsibility.

The [backup and restore contract](../design/backup-restore-contract.md) is authoritative for consistent encrypted export, stopped-server validation/publication, fresh restore authority, provider/catalog repair and same-origin/changed-origin limits. Ordinary restart continuity does not imply continuity across restore.

The [installation contract](../design/installation-contract.md) records the initial app/package tree, CLI/server release assembly, and startup boundary. Keep one root domain glossary across the workspace. Do not copy Kodiak's independently deployed applications or impose another project's issue tracker, hosting setup, or environment-generation workflow.

## Native service management

Keep native service lifecycle operations behind a small service-manager interface. Select the backend once for the machine hosting the service, keeping platform checks out of individual lifecycle commands. Implement the macOS backend initially; a future Linux backend can implement the same interface without adding placeholder implementations now.

On unsupported platforms, native service commands must report that service management is unavailable and give actionable guidance before changing host configuration. Never report a successful installation or lifecycle operation that did not happen. Native service support is separate from supported server runtimes and container platforms.

The native backend manages the same foreground server used by other packaging. Container and cloud hosting use their environment's process supervision rather than installing the native service inside that environment.

## Configuration and storage

Validate server environment/configuration at a defined startup boundary, then pass typed configuration to shared code. Avoid scattered raw environment reads and prevent browser imports of server-only configuration, credentials, database access, and service implementations. Browser-safe contracts may be shared separately.

SQLite through Drizzle is installation-owned durable storage. Keep database files and required key material in the configured data directory, including when packaged for containers. Target one active application instance per installation; a local database file is not a shared multi-replica service.

Local, tailnet, and public hosting use ordinary configurable listen/origin settings. Do not hardwire Tailscale or a cloud provider into the domain model. The [Owner request-origin rules](../design/owner-access-contract.md#origin-proxy-and-browser-request-boundaries) distinguish host-independent dashboard access and browser-bound upstream callbacks from the advertised consumer OAuth identity.
