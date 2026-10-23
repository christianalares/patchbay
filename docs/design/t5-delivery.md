# T5 — Access Groups and Connection grants

Issue [#14](https://github.com/christianalares/patchbay/issues/14), under [spec #1](https://github.com/christianalares/patchbay/issues/1). Fixed implementation baseline: `a3cf20ccd7a563c7bf1efe8995febcaabc1a67c1`. Work is isolated at `/Users/christian/.codex/worktrees/t5-access-groups/patchbay`. Actual cwd, clean starting status, baseline ref, Node 24.21.0 and pnpm 12.6.0 were verified. Live issue title/body/comments/ready label, current parent/comments, and native blocker #13 (closed) were fetched before implementation.

## Delivered boundary

Owner services create/list/inspect/rename/delete Access Groups and explicitly add/remove whole current Connection IDs with All tools grants. Hono, browser-only Start operations and authenticated HTTP CLI commands use those same services and contracts. Ordinary group operations require current Owner authority without additional password proof. UUIDs are immutable; names are display text. Generation and revision persist in SQLite. Revision-checked synchronous transactions prevent stale writes and isolate each group's grants. Global Connection deletion intentionally removes its references in every group and increments only those policy revisions atomically. Grant changes preserve shared Connection configuration/credentials.

The dashboard uses registered query/mutation/server-function factories, dedicated TanStack forms, existing official Base UI primitives, the icon registry and pushmodal registries. Failed rename input remains mounted; success closes the editor. CLI errors include safe inspect/list/current-revision guidance. Both local-online and remote Group commands use Management Credentials and `managementClient`; no new stopped-local resource bypass exists. Owner recovery preserves groups/policies while invalidating prior Owner sessions and tokens.

## Enrollment handoff to #15

This slice stores group ID, name, generation, revision and grants only. It does not generate, reveal or verify Enrollment Passwords, enroll consumers, expose a functioning MCP resource, or claim dispatch enforcement. #15 must atomically initialize purpose/installation/group/generation-bound enrollment material for **existing** #14 groups as well as newly created groups, preserving their IDs/generations/grants. Its initialization must be all-or-nothing and must never expose secrets through ordinary create/list/inspect output or query caches. Future canonical resource `O/mcp/G` uses this immutable ID; rename cannot change it, and deletion/name reuse cannot revive it. #18/#19 own revoke/reset and #17 owns Selected/Read-only/per-tool controls.

## TDD evidence

Used implement, TDD and code-review skills with the approved seam: built CLI/server, temporary durable installation and controlled upstream HTTP fixtures, observed only through public HTTP, browser and CLI operations. No private database assertions or internal service mocks.

- Create/list/inspect: genuine RED, absent POST returned 404; GREEN 1/1 in 3.1s.
- Independent shared grants/restart/removal: genuine RED, absent grant route returned 404; GREEN 2/2 in 7.7s including creation.
- Rename/deletion/invalid/stale writes/name reuse: genuine RED, absent PATCH returned 404; GREEN 3/3 in 10.5s.
- CLI management parity: genuine RED, absent command returned `COMMAND_INVALID`; later GREEN 1/1 in 8.2s after safe stale-write refresh guidance was added.
- Dashboard create/grants/retained rename/delete: genuine RED, Access Groups navigation absent; GREEN 1/1 in 6.5s. Token-bearing Start writes intentionally return 403 while anonymous writes return 401; the initial test expectation was corrected to that existing browser-only boundary.
- Global Connection deletion: genuine RED, referenced group revision stayed 2 instead of advancing to 3; GREEN 1/1 in 3.2s after atomic policy-revision updates.
- Supplemental Owner recovery/invalid authority check began GREEN after correcting the test to provide the normal browser mutation headers before asserting authentication failure: 1/1 in 5.8s. This is additional verification, not a feature RED cycle.

Pre-review checks passed: `pnpm build`; strict `pnpm typecheck` (9 tasks, 1.034s); `pnpm lint` (5 tasks, 148ms); the focused public file **7/7 in 34.4s**; `git diff --check`; and content/17 relative-link checks across README and this record. Build-cache regression remains part of the final root test command below. An earlier exact-optional test RequestInit type error was corrected by omitting the absent body field; no failed check is counted as passing.

Selected [desktop](artifacts/t5-groups-desktop.png) and [mobile](artifacts/t5-groups-mobile.png) screenshots were deliberately copied from ignored `testInfo.outputPath` artifacts and both inspected. They show the settled grant state after hydrated form submission/refetch: group/Connection names and IDs, All tools scope, removal, rename and deletion remain legible without clipped content. Ordinary test runs only capture to ignored test output. Exact checkpoint commits, full checks and the two original review reports follow below.

## Limits and retained gates

Consumer authority and provider dispatch checks arrive in #15/#16, rather than being inferred from saved policies. Only the controlled fixture probe verifies provider credential preservation after Owner recovery here. Real provider/account/client interoperability, cloud reachability, unattended consumer use, native lifecycle and subjective Owner UX acceptance remain their published gates. Developer screenshots are QA, not #40 acceptance.
