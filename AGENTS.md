# Patchbay agent instructions

Patchbay is a self-hosted server that exposes selected external-service connections to MCP consumers. Use the terms in [CONTEXT.md](CONTEXT.md); an Access Group is an access policy over shared connections, not a tenant or a human account.

## Read the relevant rules

These conventions were accepted on 2026-10-23, following a review of Kodiak and Vitalplus. They are Patchbay's rules; reference-project requirements do not automatically apply here.

- [Architecture and structure](docs/agents/architecture.md): shared services, transport adapters, configuration, and file organization.
- [Dashboard](docs/agents/dashboard.md): components, icons, forms, overlays, and routes.
- [Data access](docs/agents/data-access.md): contracts, queries, mutations, validation, and errors.
- [Code style](docs/agents/code-style.md): readability, TypeScript, and mechanical enforcement.

Read the applicable guide before changing that area. Keep a single authoritative rule in the appropriate guide and link to it from other documents.

## Product boundaries

- Preserve the accepted decisions in [docs/adr](docs/adr) and the outcomes in the [design interview](docs/design/interview.md). Historical questions in the interview are proposals; their recorded outcomes establish what was accepted.
- Keep one deployable server with a browser dashboard, MCP endpoint, and CLI management. Networking and public exposure belong to the operator; local, Docker, and cloud installations use the same application.
- Use pnpm workspaces with Turborepo for the server, CLI, and shared libraries. Workspace packages share one domain glossary; package boundaries do not imply additional deployed services. See [ADR 0011](docs/adr/0011-pnpm-workspaces-and-turborepo.md).
- Keep shared validation and permission enforcement behind every entry point. Access Group changes apply live, and each Client Authorization belongs to one group.
- Keep administrator access separate from consumer enrollment. Consumer accounts and personal dashboards are future work.
- Use SQLite through Drizzle with a durable installation data directory. Do not introduce an external database requirement or multiple independent replicas by copying another project's topology.

## Working in this repository

The initial workspace implements foreground serving and installation status. The accepted conventions do not themselves authorize implementation of the full product. Auth-library selection, later page flows, and visual tuning remain bounded implementation work; the [installation contract](docs/design/installation-contract.md) records the settled runtime and durability decisions.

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
