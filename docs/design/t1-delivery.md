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

## Integration recheck: bounded shutdown and dependency pins

Follow-up baseline: `ba2e3e1711c553965625bca2fd10b79e05b1aa6e`. The integration recheck of #10 found two additional findings in the actual checkout: Standards P3, seven server dependency ranges violated the exact-version installation contract; Spec P2, an incomplete HTTP request could keep shutdown waiting indefinitely and retain installation ownership. These corrections remain within #10; the owner-access contract from #3 is not implemented here.

SIGINT/SIGTERM now stop accepting connections, allow five seconds for existing requests to drain, and terminate remaining HTTP connections after that deadline. Repeated shutdown handling does not extend the deadline. The timer is unreferenced and cleared on server closure; installation resources are released only after closure. The [installation contract](installation-contract.md#startup-and-configuration) records this boundary and the installed Node 24.21 HTTP API evidence.

The public CLI/process regression sends incomplete headers and expects shutdown within seven seconds, then restarts with the same status/identity. It failed before the runtime change with `Shutdown did not finish within seven seconds` (7.9 seconds for the test), then passed after the fix (6.9 seconds including startup/restart). A second public-process check completes an existing request during SIGINT draining, verifies a contender still receives `INSTALLATION_BUSY`, and observes the original successful response and clean exit. Neither test mocks internal services or queries SQLite as an assertion.

The seven dependency specifiers now exactly match their previously installed/locked versions: Base UI 1.9.0, Inter 5.3.0, class-variance-authority 0.7.1, cn 0.5.0, Lucide React 1.61.0, tw-animate-css 1.4.0, and shadcn 4.22.1. The lockfile changes only these specifiers, with no resolved-version or dependency upgrades.

Verification on the same macOS arm64 / Node 24.21.0 / pnpm 12.6.0 host:

- `pnpm install --frozen-lockfile`: passed after pinning.
- `pnpm test:installation --grep 'shutdown'`: both public-process checks passed.
- `pnpm typecheck`, `pnpm lint`, and `pnpm build`: passed.
- `pnpm test`: all 18 CLI/HTTP/browser integration tests passed (41.7 seconds), including the two shutdown checks.
- Documentation content/local-link check: both changed documents checked; all relative links resolve. `git diff --check`: passed.

The fresh two-axis follow-up review compares the committed corrections against the follow-up baseline above. Earlier review and release evidence remains historical; these local checks do not establish native lifecycle, other platforms, provider/client interoperability, or subjective owner acceptance.

### Follow-up Standards

The independent reviewer inspected all six changed files in the actual checkout at checkpoint `b86619f`, the test fixture/contracts, applicable guides, installation contract, ADRs, and live #10. One P3 finding: the new contender failure assertion consumed `JSON.parse` through implicit `any`, violating the documented untrusted-boundary validation rule. Commit `6d008eb` parses into `unknown` and validates with the existing `failureSchema`; the reviewer rechecked the committed correction and confirmed zero outstanding Standards findings and zero smell findings. Typecheck, lint, and both focused shutdown tests passed again after the correction.

### Follow-up Spec

The separate reviewer inspected the actual committed diff, live #10 and parent #1 comments, current installation contract, delivery record, relevant guides, and installed Hono implementation. Zero Spec findings: shutdown draining, bounded termination, resource ordering, and unchanged resolved dependency versions satisfy the bounded follow-up. The reviewer independently ran both public shutdown tests successfully (8.6 seconds) and checked the failure-schema correction without identifying a Spec concern.

Follow-up review totals: Standards 1 (P3: test output validation, fixed and rechecked), Spec 0; zero outstanding findings on either axis. Both follow-up reviewers had actual checkout/tool access, unlike the historical inline-packet review above.

Final post-review `pnpm test`: all 18 integration tests passed again (41.5 seconds). The final documentation content/local-link check passed for both changed documents and all five relative links; `git diff --check` passed.

## Established database-loss follow-up

Follow-up baseline: `73b7aabe6f6012ad971f9ba2dfcb63a503da106d`. The reopened [#10](https://github.com/christianalares/patchbay/issues/10) exposed a public fault: start to readiness, stop, remove only `patchbay.sqlite`, and restart with the retained key/lock. The first regression failed before the fix: expected nonzero startup, received exit 0 after the fixture stopped the silently ready replacement server (6.0 seconds).

The [D1 publication protocol](installation-contract.md#durable-publication-and-incomplete-state) now uses key-authenticated `installation-state.json` with fixed identity and initializing/published phases. Publication is ordered through private staging files, file fsync, atomic rename, and directory fsync under exclusive installation ownership. The published phase is durable before readiness. A missing established database fails `STATE_INCOMPLETE` without creating a replacement or replacing the key; restoring its matching original database recovers the original public identity. Metadata corruption, a foreign record, or an identity disagreement fails closed. Final/staged metadata receives the same private ownership, mode, symlink, and hardlink validation as other storage.

Valid older databases with their matching key upgrade without changing identity after history/key validation. An older key without a database is ambiguous and requires recovery, even if it might have come from an interrupted first start. New interrupted first initialization is distinguishable: the key name is durable before its authenticated initializing record, and recovery retains the record's fixed identity. Stale metadata staging never overrides an authoritative published record. The publication file is required input to forthcoming complete backup/restore work; it cannot restore lost data itself.

The existing OS write-limit regression now precreates only the lifetime lock, and allows small key/metadata files while denying SQLite growth (`ulimit -f 1`). The real interrupted process supplies an authenticated initializing record for the crash fixtures. Public restart/API assertions cover interruption before key publication, before migrations, before installation insertion, and after database publication. No internal collaborators are mocked and no SQLite query is used as an assertion; SQL damage remains operator fault injection.

Focused results after the fix: database-loss and matching restore passed (2.2 seconds); OS write-failure plus the four interruption windows plus database-loss passed together (3 tests, 13.6 seconds); older-state compatibility passed (3.1 seconds); metadata/identity integrity passed (4.0 seconds); final/staged metadata file safety passed (4.2 seconds). Frozen install, typecheck, lint, and build passed on the previously recorded macOS arm64 / Node 24.21.0 / pnpm 12.6.0 host. Physical power-loss, native lifecycle, release/archive relocation, other platforms, providers/clients, and subjective owner acceptance were not rerun or established by this follow-up.

`pnpm test`: all 22 real CLI/HTTP/browser integration tests passed (59.6 seconds). Documentation content/local-link checks passed for the three changed documents and all 16 relative links; `git diff --check` passed.

### Established-state Standards review

The fresh read-only reviewer inspected the actual committed checkout against the follow-up baseline at checkpoint `4f507ac`. Zero documented-standard violations and one minor possible Duplicated Code finding: the publication identity comparison appeared before existing-state migrations and again after status construction. Commit `e631d15` centralizes that comparison in `verifyPublicationIdentity`, preserving both validation checkpoints. Typecheck, lint, build, and the three relevant public interruption/database-loss/integrity tests passed again (15.0 seconds). The reviewer rechecked the committed correction and confirmed zero outstanding documented violations or baseline smells.

### Established-state Spec review

The independent reviewer inspected the actual committed diff, live #10 and parent #1 comments, sole closed blocker #2, D1 contract, ADR 0012, and delivery claims. Zero Spec findings. The reviewer independently passed all six focused public durability/publication tests (24.5 seconds), then rechecked the committed helper correction at `e631d15` and confirmed both validation checkpoints remain intact. Both reviewers had actual filesystem/tool access and made no source or tracker changes.

Follow-up review totals: Standards 0 documented violations and 1 minor smell judgment (fixed and rechecked); Spec 0. No outstanding findings on either axis.

Final post-review `pnpm test`: all 22 integration tests passed again (59.0 seconds). Final content/local-link checks passed for all three changed documents and 16 relative links; `git diff --check` passed. No platform, release, provider/client, or owner-acceptance gate is implied.
