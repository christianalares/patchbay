# Architecture and structure

## Shared services and thin adapters

Patchbay has one deployable server. TanStack Start serves the dashboard; Hono exposes browser-facing JSON endpoints; the MCP adapter exposes consumer tools. All three call the same backend services. Start server functions call those services directly in process; there is no required HTTP round trip through Hono. See [ADR 0010](../adr/0010-shared-services-behind-transport-adapters.md).

Backend services own business operations, input validation, and permission enforcement. Transport adapters verify their incoming authentication, establish a trusted request context, invoke services, and translate results/errors into the appropriate protocol. Keep HTTP, Start, and MCP response types out of shared business logic.

Services enforce live authority at every entry point. Derive Workspace access
from the verified User session or Client Authorization. Apply current membership,
Member Connection Grants, and per-Client Connection Grants before discovery or
dispatch. Dashboard visibility does not grant authority. Follow the [Client grant
decision](../adr/0038-give-each-client-authorization-its-own-connection-grants.md)
and [collaborative OAuth contract](../design/collaborative-pilot-contract.md#human-mcp-client-callbacks).

Installation Operator setup and stopped maintenance use database and key
custody. Browser administration uses current Workspace roles. The CLI
and browser transports share operations with the server.

Keep upstream credentials and provider-specific transport details behind the backend boundary. Provider definitions are versioned data consumed by supported adapters; catalog updates must not introduce arbitrary downloaded executable code.

The [upstream profiles contract](../design/upstream-profiles-contract.md) is authoritative for supported MCP/OpenAPI features, per-Connection credentials, upstream OAuth completion, network authority, bounded schema work, and the adapter's final outbound handoff.

The [required provider routes contract](../design/provider-routes-contract.md) selects Notion's hosted MCP OAuth default, the retained manual Notion REST setup, and the bounded Google REST definitions, with their app/resource prerequisites and separate fixture/real-account evidence. Catalog presence does not establish account eligibility or consent.

Use the [Slack Web API contract](../design/slack-web-api-contract.md#deployment-configured-slack-app)
for the deployment-configured OAuth app.

## Organize by responsibility

Use pnpm workspaces and Turborepo to orchestrate package builds, type checks, and tests. The workspace boundaries are server and CLI applications, shared backend services, and browser-safe contracts. Extract a small utility library when code such as `tryCatch` has concrete consumers across packages. See [ADR 0011](../adr/0011-pnpm-workspaces-and-turborepo.md) and the [quality commands](code-style.md#enforcement).

Keep workspace dependencies linked (`injectWorkspacePackages: false`). Turbo restores build outputs on cache hits without running package build scripts, so script-triggered synchronization of injected copies cannot establish runtime correctness. The pinned pnpm supports ordinary linked workspaces in `deploy`. Release assembly uses that default implementation. The root test command verifies hosted GitHub signup on PostgreSQL after both a cold build and a fresh frozen install whose builds all restore from cache. See [pnpm deploy](https://pnpm.io/cli/deploy), [pnpm 12.2 release notes](https://github.com/pnpm/pnpm/releases/tag/v12.2.0), and [Turbo caching](https://turborepo.dev/docs/crafting-your-repository/caching).

- Use `apps/` for executable/deployable programs and `packages/` for imported libraries when those boundaries exist. A folder boundary does not imply another deployed service.
- Treat application packages as entry points; share libraries rather than importing one application from another. Keep browser-safe contract exports separate from server-only implementations.
- Group business operations by domain capability, such as Connections or Workspace membership. Keep adapters thin and dependencies directed toward shared services and contracts.
- Extract a package when it has a clear owner and consumer boundary. Avoid a package per feature or speculative abstraction before a concrete need appears.
- Name files and folders with stable kebab-case capability or role names. Use framework-required names for routes and generated files.
- Keep domain logic out of generic utility folders. Small local helpers belong near the code they serve; shared helpers need a specific responsibility.

The [backup and restore contract](../design/backup-restore-contract.md) is authoritative for consistent encrypted export, stopped-server validation/publication, fresh restore authority, provider repair and publication uncertainty. Ordinary restart continuity does not imply continuity across restore.

The [installation contract](../design/installation-contract.md) records PostgreSQL key custody, release assembly, and startup. Keep one root domain glossary across the workspace.

## Configuration and storage

Validate server environment/configuration at a defined startup boundary, then pass typed configuration to shared code. Avoid scattered raw environment reads and prevent browser imports of server-only configuration, credentials, database access, and service implementations. Browser-safe contracts may be shared separately.

Use Drizzle with PostgreSQL. Follow the [installation contract](../design/installation-contract.md#durable-storage-and-migrations) for key custody, concurrent access and stopped maintenance.

Local, tailnet, and public hosting use the same listener and advertised origin
configuration. Follow the [installation contract](../design/installation-contract.md#startup-and-configuration)
for origins and readiness.
