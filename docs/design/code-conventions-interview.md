# Code conventions mini-interview

Started 2026-10-23 at the user's explicit request to run a mini grill-with-docs session about code, rules, structure, and the dashboard stack. The user accepted all six recommendations on the same date. This is the discussion record; the accepted repository rules are linked below. The mini-interview does not authorize product implementation or publish a broader specification.

## Scope and existing decisions

The product and hosting decisions in the main [interview](interview.md) and `docs/adr/` remain in force: one deployable server, browser dashboard and CLI, shared connection catalog, SQLite through Drizzle, and the accepted security boundaries. This mini-session chooses code conventions without reopening those product choices.

Use one concise question round and follow up only on genuinely unsettled choices or dependencies. Once there is shared understanding, record the agreed rules in `AGENTS.md` and focused `docs/agents/` documents; use an ADR only for a consequential architectural trade-off. Do not install dependencies, scaffold applications, or implement the product as part of the interview.

## Framework documentation

- Checked current official [TanStack Start](https://tanstack.com/start/latest/docs/framework/react/overview), [shadcn](https://ui.shadcn.com/docs/components), and [Hono Node.js](https://hono.dev/docs/getting-started/nodejs) documentation for the proposed framework directions. No exact package versions, framework-specific APIs, or migration recipes have been selected or verified in Patchbay yet.

## Mini round 1

Question numbers here are local to this mini-interview, separate from the earlier product interview. These are the original questions; all six recommendations were accepted in the user's reply.

1. **UI primitives:** Use shadcn/Base UI with Tailwind and the Mira preset, or choose another component system? Recommend Mira. Generate primitives from the official CLI and registry, and agree on visual tuning separately.
2. **Icons:** Require a shared typed `Icon`/`IconName` registry and named Lucide imports, or choose another icon family/API? Recommend retaining the typed registry and Lucide; generated UI primitives keep a narrow direct-import exception. Keep provider logos as separate assets.
3. **Forms and overlays:** Use TanStack Form in dedicated form components, with pushmodal registries for dialogs, sheets, and alerts? Recommend dedicated form components and overlay registries. Containers own mutations, close on success, and preserve failed input. The concrete primitive adapter follows the UI choice.
4. **Start organization and data contracts:** Adopt nested routes and public/protected layouts; `queries`, `mutations`, and `server-fns` domain files with explicit index registries; shared input validators; and derived query/mutation input/output types? Recommend this baseline, keeping transport-dependent details open until the backend boundary is agreed. Never copy version-specific APIs without checking the selected implementation/version.
5. **Backend boundary:** Should Start server functions call a typed Hono API or directly call shared backend services that Hono also exposes to the remote CLI/API? Recommend shared services with thin Start/Hono/MCP adapters in the one server, avoiding an obligatory HTTP round trip from the server to itself. Validation and authorization must be shared and enforced regardless of the adapter; no independent business logic or permission implementation per entry point. Exact package layout is downstream of this choice.
6. **Code style and enforcement:** Carry over blank lines between logical steps, braced control flow, named await results, explicit returns for multiline arrows, error-first tryCatch only for handled failures, stable kebab-case file naming, strict TypeScript, and Biome? Recommend yes, enforcing the mechanically checkable parts and documenting the rest. Relevant behavioral/security tests remain required; do not create low-value tests that merely mirror formatting or trivial implementation.

## Accepted outcomes

The user's reply was agreement to recommendations 1–6. The mini-interview is settled:

1. **Components:** shadcn/Base UI and Tailwind, starting from Mira, with official CLI/registry primitives. Final styling is separate.
2. **Icons:** Lucide behind a shared typed `Icon`/`IconName` registry, with the narrow generated-primitive exception.
3. **Forms and overlays:** Dedicated TanStack Form components and pushmodal registries for dialogs, sheets, and alerts. Containers own mutations and successful closing; failed input remains available.
4. **Routes and contracts:** Nested public/protected route layouts; domain query, mutation, server-function, and validator registries; derived input/output types; registered factories for fetching and cache operations.
5. **Backend:** Shared services with thin Start, Hono, and MCP adapters. Start calls services directly in process. Shared validation and permission enforcement apply regardless of entry point. Recorded in [ADR 0010](../adr/0010-shared-services-behind-transport-adapters.md).
6. **Readability and tooling:** Braced control flow, blank lines between logical steps, named awaited results, explicit multiline returns, error-first `tryCatch` for handled failures, stable kebab-case filenames, strict TypeScript, and Biome.

These rules are recorded in [AGENTS.md](../../AGENTS.md) and the focused [architecture](../agents/architecture.md), [dashboard](../agents/dashboard.md), [data-access](../agents/data-access.md), and [code-style](../agents/code-style.md) guides.

## Downstream design

Concrete app/package paths, library versions and auth/runtime integration still need implementation planning within these boundaries. Detailed page flows, final styling, and remaining recovery/interoperability guarantees belong to the broader product design. They do not reopen the six accepted conventions, and this documentation change does not scaffold or implement the application.
