# T1 — Start and inspect one Patchbay installation

Issue: [#10](https://github.com/christianalares/patchbay/issues/10). Decision prerequisite: [#2](https://github.com/christianalares/patchbay/issues/2), resolved with owner-approved key custody and LaunchAgent semantics in the [installation contract](installation-contract.md) and [ADR 0012](../adr/0012-installation-key-custody-and-lifecycle.md).

Review baseline: `c0eac33f665f04f730cac0da423f43e917e0778d`. Branch: `codex/installation-startup`. This record describes the bounded status/startup slice; parent #1 remains open.

## Delivered behavior

The built CLI launches one foreground server. TanStack Start reads the shared installation service directly; Hono exposes the same safe status at `/api/installation/status`, and the CLI reads that live endpoint. The dashboard and CLI report readiness, owner setup required, installation ID, and creation time. No owner credentials, Connections, Access Groups, or MCP authorization are implemented by this slice.

SQLite/Drizzle migrations, the installation key/verifier, and an exclusive process-lifetime SQLite lock use the configured private durable directory. SIGINT/SIGTERM release resources; the kernel releases ownership after a process crash. Restart preserves identity. Invalid configuration, busy ports, unsafe storage, missing/mismatched keys, and corrupt/newer/changed migration state fail safely without silently resetting the installation.

The workspace provides shared backend services, browser-safe contracts, and a small error utility with concrete CLI/server consumers. The server and CLI remain entry points. A release assembler packages both applications and production dependencies as one native-platform directory/archive; this does not implement Docker or native service installation.

## Verification evidence

Host: macOS 26.6.2 arm64, Node 24.21.0, pnpm 12.6.0, Chromium through Playwright 1.64.1. Exact dependency versions are in the lockfile; the status primitives were generated with shadcn 4.22.1, Base UI, preset `b1tM29wmY` (Mira).

- `pnpm build`: passed.
- `pnpm typecheck`: passed across all packages, application/runtime code, and test code.
- `pnpm lint`: passed root and package Biome checks.
- `pnpm test`: 13 integration tests passed in the first full run; after review fixes and configuration regressions, all 16 passed in the final full run. Individual behavioral seams were exercised red before green; initial harness/browser prerequisites were corrected before counting behavioral failures.
- `pnpm release`: passed after final source fixes. Four tests passed against the archive extracted outside the checkout: browser/CLI parity, restart, OS write-failure recovery, and unpublished migration/insertion recovery. The packaged `bin/patchbay --help` also passed without pnpm at runtime.
- Desktop/mobile visual inspection: rendered correctly, no browser errors or mobile horizontal overflow. This is developer verification, not subjective owner acceptance.
- Documentation content/link check: 8 changed documents and 41 local links passed.

The tests drive built processes, HTTP, and a real browser. SQLite statements used to damage migration history are operator fault injection, not database assertions. Assertions use observable status/failure responses and filesystem recovery/security outcomes. These are automated local results; no provider/client matrix, native lifecycle, container/cloud deployment, or subjective owner acceptance is claimed.

## Review

Checkpoint: `aebb8b1`. The two reviewers received separate inline source packets because their sessions lacked filesystem tools; the parent inspected actual files, build configuration, generated imports, and the relocated release.

### Standards

Two documented violations in the test fixture: unvalidated HTTP status JSON escaped as `any`, and readiness polling used native catch for ordinary recovery. Both now use the public status schema and shared error-first helper. No supported baseline smell findings were reported in the supplied substantive modules.

### Spec

One P1 finding: interrupted first initialization could leave a database that could not restart without a backup. Initialization now publishes a flushed key and fully migrated/initialized database atomically. Unpublished temporary files are rebuilt under the process lock; authoritative state remains protected. The process-level OS write-limit test failed before this fix and passed afterward; additional crash fixtures cover interruption before migrations and before singleton insertion.

Parent inspection also found blank directory/host inputs could select an unintended directory/bind. They now fail before durable writes, with a red/green public-process regression test. Final typecheck/lint/build checks and all 16 tests passed; both reviewers confirmed zero outstanding findings in the supplied changes. The rebuilt/relocated release passed its four selected tests.

Review totals: Standards 2 (worst: unvalidated fixture JSON), Spec 1 (P1: interrupted first-start recovery); all findings fixed.
