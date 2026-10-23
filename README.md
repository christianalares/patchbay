# Patchbay

Patchbay is a self-hosted MCP toolbox for named external-service Connections, shared through live Access Group policies. One server provides a browser dashboard, management endpoints, and an MCP interface, with CLI administration.

The v1 specification and delivery plan are approved and published. This repository currently contains the design, accepted code conventions, and implementation handoff; application implementation starts with the published decision/implementation frontier.

## Start building

Read [AGENTS.md](AGENTS.md) and the [implementation handoff](docs/design/v1-implementation-handoff.md). `CLAUDE.md` links to the same agent instructions.

Start with [D1 — installation and durability contract](https://github.com/christianalares/patchbay/issues/2), then [T1 — start and inspect one installation](https://github.com/christianalares/patchbay/issues/10) once its blocker is resolved. The handoff contains a suggested new-session prompt and the complete issue index.

## Planning and conventions

- [Published v1 specification](https://github.com/christianalares/patchbay/issues/1) and [local mirror](docs/design/v1-spec.md).
- [Approved vertical implementation breakdown](docs/design/v1-ticket-breakdown.md).
- [Domain glossary](CONTEXT.md) and [architectural decisions](docs/adr).
- [Delivery workflow](docs/agents/workflow.md) and [GitHub tracker conventions](docs/agents/issue-tracker.md).

The accepted direction is a pnpm/Turborepo workspace, TanStack Start dashboard, shared backend services behind Start/Hono/MCP adapters, and SQLite through Drizzle with durable installation state. Detailed runtime and release contracts remain explicit decision gates.
