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

## Independent integration and packaged verification

The orchestrator integrated the three ordered worker commits as `0d0d7e1`, `be7dfb0` and `7479edf` on `codex/v1-integration`. Before adding this evidence, the final worker and integration trees differed only in the orchestration ledger: all application, test and release inputs matched. Frozen installation passed; build restored five cached tasks, typecheck restored nine, and package lint restored five. A fresh root Biome check passed across 135 files. Three selected public integration cases passed in 14.5s: Owner recovery/authority preservation, global Connection deletion/stale policy rejection, and the browser grant/retained-input journey. Documentation checks passed for two changed Markdown files and 19 relative links/anchors. Both selected desktop/mobile screenshots were independently inspected and remain legible without horizontal clipping.

`pnpm release` passed on that integrated source. The retained macOS arm64/Node 24 archive is `/Users/christian/dev/own/patchbay/release/evidence/t5-f7ac737/patchbay-0.1.0-darwin-arm64.tar.gz`, **254,701,918 bytes**, SHA-256 **`88a5bd0c9e924cdb26629c7817f247bac1006843edde5abbb2d75d6816e66654`**. Source and retained-copy hashes match. The implementation source is `f7ac7378aa003e224e1409e5859c1dc579534d7a`; `080eaa1` changes only the test helper/review record, and the final worker `0b4f14ac6b058ba751b0b36952444c5ed1199811` adds verification evidence.

An independent launcher-only check extracted this exact retained archive outside the repository and verified that every symlink remained contained. Through public HTTP and private CLI profiles it passed independent shared All tools grants, safe stale-write guidance, immutable identity through rename, restart continuity, isolated grant removal, deletion/name reuse, and Owner recovery preserving group IDs/policies plus both Connection credentials. Prior Owner tokens failed, ordinary group JSON contained only the allowed metadata fields, group changes caused no upstream requests, and neither Owner cookies nor Management Credentials leaked upstream. This is packaged controlled-fixture evidence; other platforms, publication and the real-world acceptance gates remain open.

## Review checkpoint

Implementation checkpoint: `f7ac7378aa003e224e1409e5859c1dc579534d7a` (`feat: manage Access Groups and shared Connection grants (#14)`). Both fresh actual-tool reviewers independently read the nonempty `a3cf20ccd7a563c7bf1efe8995febcaabc1a67c1...f7ac7378aa003e224e1409e5859c1dc579534d7a` diff (38 files). Both original reports arrived before any source was edited. Standards received the source inventory and all 12 Fowler heuristics in full; Spec independently fetched live #1/#14 and the native blocker. The reports below are preserved separately.

## Original Standards report

Reviewed pinned checkpoint `f7ac7378aa003e224e1409e5859c1dc579534d7a` against `a3cf20c...f7ac737`. Verified the requested checkout, refs, clean status, and nonempty 38-file diff. Read-only review; no checks or mutations performed.

**Documented standards:** No breaches found. The shared validation/authority boundary, browser-safe contracts, data registries, dedicated forms, and overlay ownership follow the applicable guides. Tooling-enforced rules were excluded.

**Judgment heuristic — possible Duplicated Code:** `apps/cli/tests/access-groups.spec.ts:65–73`, `:210–218`, and `:694–702` repeat the same authenticated management-request helper:

```ts
async function request(path: string, method = "GET", input?: unknown) {
  const response = await fetch(`${base}/${path}`, {
    method,
    headers,
    ...(input === undefined ? {} : { body: JSON.stringify(input) }),
  });
  expect(response.status).toBe(200);
  return response.json();
}
```

Extract one test helper accepting the base URL and headers so future request/response-handling changes have one home. This is a maintainability judgment, not a hard documented breach.

No other baseline smells identified. Thin transport and registry wrappers are consistent with the repository’s explicit architecture.

## Original Spec report

0 Spec findings at `f7ac7378aa003e224e1409e5859c1dc579534d7a`, reviewed against the pinned baseline and live #1/#14 bodies/comments. #14 is ready-for-agent; native blocker #13 is closed.

The implementation satisfies the bounded requirement to “manage Access Groups and All tools Connection grants”: dashboard, HTTP API, and authenticated online CLI share Owner-enforced services; immutable IDs, generations, revisions, and independent grants persist. Revision checks reject stale/invalid writes, and global Connection deletion updates only affected group revisions. Public tests cover restart, shared-policy isolation, recovery, safe failures, and retained rename input.

No missing or partial T5 requirements, unrequested behavior, or incorrectly implemented requirements found. Enrollment/OAuth and authorization lists (#15), dispatch (#16), per-tool modes (#17), revoke (#18), and reset (#19) remain explicit deferred gates. The documented #15 atomic initialization requirement covers existing T5 groups.

Read-only review only; no builds, tests, installs, edits, commits, or tracker mutations performed.

## Review response

Consolidated the three identical public-request helpers into one local `successfulManagementRequest(base, headers)` helper. It still drives only public HTTP and asserts expected successful responses; no application behavior or test assertion changed. The final same-axis delta reports and verification follow below.

Review-fix commit: `080eaa193e1f6a2c6841c583ecab04c7b290da27` (`refactor: consolidate public group test requests after review (#14)`). The three affected public tests passed **3/3 in 15.2s**; strict typecheck passed. Both same-axis reviewers checked the pinned `f7ac7378aa003e224e1409e5859c1dc579534d7a...080eaa193e1f6a2c6841c583ecab04c7b290da27` delta. Application implementation remains the original `f7ac737` checkpoint; this fix changes only the tests and this record.

## Final Standards report

Reviewed `f7ac737...080eaa1` in the verified clean checkout, using pinned reads.

The previous **possible Duplicated Code** finding is resolved: `successfulManagementRequest(base, headers)` now owns the shared request handling, and all three tests use it. Request behavior and assertions remain unchanged.

**Final Standards result:** 0 documented-standard breaches; 0 unresolved baseline smells. No new findings in the delta.

Read-only review; no builds, tests, edits, or tracker mutations performed.

## Final Spec report

0 Spec findings in `f7ac7378aa003e224e1409e5859c1dc579534d7a...080eaa193e1f6a2c6841c583ecab04c7b290da27`.

The extracted `successfulManagementRequest(base, headers)` preserves all three helpers’ request construction, status assertions, and JSON responses. Tests still use the required public HTTP seam; application behavior and coverage are unchanged. Documentation preserves both original reports, the response, and deferred issue gates.

No spec regressions, missing requirements, or scope creep found. Read-only review; no builds, tests, edits, or mutations performed.

Review totals: Standards originally 0 documented breaches / 1 judgment heuristic, now 0 outstanding; Spec 0 original / 0 final. No cross-axis reranking.

## Final verification

At source/test commit `080eaa193e1f6a2c6841c583ecab04c7b290da27`, `pnpm test` passed with no failures:

- **77/77 application tests**, 6.5 minutes; Turbo 6 successful tasks, 4 cached, total 6m31.145s.
- **1/1 cold/fresh-install cache regression**, 26.109s: all 5 build tasks reported MISS on the cold build and HIT after a fresh frozen install, and both public Owner journeys passed.
- `pnpm lint` passed again before the full test run (5 successful tasks, 122ms). Strict `pnpm typecheck` and formatting passed after the review fix. No source changed after this full run; only the final evidence record was completed.

Full-run output is `/tmp/patchbay-t5-full-test.log`; focused build/type/lint outputs use `/tmp/patchbay-t5-{build,typecheck,lint}.log` in this worker session. Content/relative-link checks and `git diff --check` passed after completing this record. All test-owned installations/upstreams/processes were disposed by the public fixtures; the final process audit found no running CLI/server from this checkout. Selected QA images are intentionally preserved above. No manual test installation was retained. Root owns final integration/release assembly and packaged-runtime evidence; this worker did not duplicate it.
