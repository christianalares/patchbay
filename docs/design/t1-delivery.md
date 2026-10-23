# T1 — Start and inspect one Patchbay installation

Issue: [#10](https://github.com/christianalares/patchbay/issues/10). Decision prerequisite: [#2](https://github.com/christianalares/patchbay/issues/2), resolved with owner-approved key custody and LaunchAgent semantics in the [installation contract](installation-contract.md) and [ADR 0012](../adr/0012-installation-key-custody-and-lifecycle.md).

Review baseline: `c0eac33f665f04f730cac0da423f43e917e0778d`. Branch: `codex/installation-startup`. This record describes the bounded status/startup slice; parent #1 remains open.

## Delivered behavior

The built CLI launches one foreground server. TanStack Start reads the shared installation service directly; Hono exposes the same safe status at `/api/installation/status`, and the CLI reads that live endpoint. The dashboard and CLI report readiness, owner setup required, installation ID, and creation time. No owner credentials, Connections, Access Groups, or MCP authorization are implemented by this slice.

SQLite/Drizzle migrations, the installation key/verifier, and an exclusive process-lifetime SQLite lock use the configured private durable directory. SIGINT/SIGTERM release resources; the kernel releases ownership after a process crash. Restart preserves identity. Invalid configuration, busy ports, unsafe storage, missing/mismatched keys, and corrupt/newer/changed migration state fail safely without silently resetting the installation.

The workspace provides shared backend services, browser-safe contracts, and a small error utility with concrete CLI/server consumers. The server and CLI remain entry points. A release assembler packages both applications and production dependencies as one native-platform directory/archive; this does not implement Docker or native service installation.

## Verification evidence

Host: macOS arm64, Node 24.21.0, pnpm 12.6.0, Chromium through Playwright 1.64.1. Exact dependency versions are in the lockfile; the status primitives were generated with shadcn 4.22.1, Base UI, preset `b1tM29wmY` (Mira).

- `pnpm build`: passed.
- `pnpm typecheck`: passed across all packages, application/runtime code, and test code.
- `pnpm lint`: passed root and package Biome checks.
- `pnpm test`: 13 integration tests passed in the first full run. Individual behavioral seams were exercised red before green; initial harness/browser prerequisites were corrected before counting behavioral failures.
- `pnpm release`: directory assembly passed; relocated archive/browser smoke verification is pending below.
- Documentation content/link check and the two-axis committed-diff review are pending.

The tests drive built processes, HTTP, and a real browser. SQLite statements used to damage migration history are operator fault injection, not database assertions. Assertions use observable status/failure responses and filesystem recovery/security outcomes. These are automated local results; no provider/client matrix, native lifecycle, container/cloud deployment, or subjective owner acceptance is claimed.

## Review

The repository workflow requires a committed checkpoint before `code-review` compares `<baseline>...HEAD`. Standards and Spec reviews run separately against that checkpoint. Record their findings and verified fixes here before closing the slice.
