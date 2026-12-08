# Patchbay agent instructions

Patchbay serves named Connections to MCP Clients in Personal and Shared Workspaces. Use the terms in [CONTEXT.md](CONTEXT.md).

## Read the relevant rules

Follow Patchbay's guides for the area you change. The [coding standards decisions](docs/design/code-standards-review-2026-11-27.md) record the agreed rules and verification.

- [Architecture and structure](docs/agents/architecture.md): shared services, transport adapters, configuration, and file organization.
- [Dashboard](docs/agents/dashboard.md): components, icons, forms, overlays, and routes.
- [Data access](docs/agents/data-access.md): contracts, queries, mutations, validation, and errors.
- [Code style](docs/agents/code-style.md): readability, TypeScript, and mechanical enforcement.

Keep a single authoritative rule in the appropriate guide and link to it from other documents.

## Product boundaries

- Preserve the accepted decisions in [docs/adr](docs/adr) and the outcomes in the [design interview](docs/design/interview.md). Historical questions in the interview are proposals; their recorded outcomes establish what was accepted.
- Keep one deployable server with a browser dashboard, MCP endpoint, and CLI management. Networking and public exposure belong to the operator; local, Docker, and cloud installations use the same application.
- Use pnpm workspaces with Turborepo for the server, CLI, and shared libraries. Workspace packages share one domain glossary; package boundaries do not imply additional deployed services. See [ADR 0011](docs/adr/0011-pnpm-workspaces-and-turborepo.md).
- Keep shared validation and permission enforcement behind every entry point. Apply Workspace membership and each Client Authorization’s Connection Grants live.
- Keep Installation Operator authority, Workspace roles, and OAuth Client Authorizations distinct.
- Storage changes follow the [installation contract](docs/design/installation-contract.md#durable-storage-and-migrations) for PostgreSQL key custody, concurrent access, and migrations.

## Working in this repository

For implementation sessions, read the [delivery workflow](docs/agents/workflow.md) and [implementation handoff](docs/design/v1-implementation-handoff.md). Work from the approved published issue graph and its live blockers.

Use official documentation and the installed version's APIs when implementing a library integration. Do not copy an older reference-project API and assume it still applies. Generate supported UI primitives through the official CLI/registry.

Verify meaningful behavior and security boundaries when implementing them. Run the available type, lint, and relevant test checks; do not invent commands that the repository does not provide. Avoid tests that merely mirror trivial implementation or formatting. Documentation-only changes need a content and link check.

## Maintaining the documentation

- Keep [CONTEXT.md](CONTEXT.md) a concise domain glossary; implementation instructions belong in these guides.
- Record consequential architectural trade-offs as short, sequentially numbered ADRs. Do not create an ADR for every routine library or file choice.
- Keep discussion history in `docs/design/` and parked ideas in `docs/inbox/`. Preserve original captured wording and distinguish accepted decisions from open questions.
- Update rules when a decision changes rather than layering conflicting instructions over old ones.

## Agent skills

### Issue tracker

Issues and approved specs live in GitHub Issues for `christianalares/patchbay`. See [issue-tracker.md](docs/agents/issue-tracker.md).

### Domain docs

Single-context: root `CONTEXT.md` and `docs/adr/`. See [domain.md](docs/agents/domain.md).
