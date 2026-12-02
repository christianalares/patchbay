# Development topology

Root `pnpm dev` runs two persistent Turborepo tasks. The site task runs a
separate TanStack Start app that initially displays “Patchbay”. The Patchbay
server task opens the dashboard and human MCP listeners in one process. Both
listeners use the same installation, authorization state, and services. See
[ADR 0010](../adr/0010-shared-services-behind-transport-adapters.md).

| Surface | Local development | SaaS |
| --- | --- | --- |
| Site | `http://localhost:3000` | `https://patchbay.dev` |
| Dashboard and OAuth authorization server | `http://localhost:3001` | `https://app.patchbay.dev` |
| Human MCP resource | `http://localhost:4000/mcp` | `https://mcp.patchbay.dev/mcp` |

The server starts both application listeners before reporting readiness and
closes both on startup failure or shutdown. Stopping the root command stops
the site and the Patchbay server. A single server task reuses the runtime's
existing listener lifecycle and avoids adding an internal forwarding hop.
The [development implementation ticket](https://github.com/christianalares/patchbay/issues/88)
verifies root startup, shutdown, and restart through an isolated installation.

Development binds to loopback by default and supports explicit advertised
HTTPS origins for an operator-configured reverse proxy. Each run has one
canonical MCP resource URL. Root `pnpm dev` uses `DATABASE_URL` and `AUTH_SECRET` to share
PostgreSQL state with other worktrees or a reachable staging installation.
Each process keeps its own listener and origin settings. Older development
directories can use `PATCHBAY_DEV_DATABASE_URL` and their existing local key.
Without either URL, root dev uses SQLite. See the [development setup](../../README.md#develop-the-full-stack)
for the stopped CLI and test instructions.
Follow [ADR 0033](../adr/0033-use-a-dedicated-hosted-mcp-origin.md) for the OAuth
split and [the collaborative contract](collaborative-pilot-contract.md#human-mcp-client-callbacks)
for callback hostname restrictions.

The same application release runs on a home machine or VPS with Compose and
with managed PostgreSQL for SaaS. See [Docker operations](../operations/docker.md)
and [ADR 0034](../adr/0034-use-postgres-for-saas-and-self-hosting.md). Configured
network Connections continue to follow the
[internal Connection contract](upstream-profiles-contract.md#endpoint-and-credential-authority).
