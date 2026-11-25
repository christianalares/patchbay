# Trigger.dev Connection delivery

Trigger.dev is available as a bundled API app with six operations: list runs,
retrieve a run, read its trace, trigger a task, cancel a run and replay a run.
Each Connection uses its own environment API key and the existing credential
storage, network checks and live Access Group enforcement.

The Owner requested a built-in integration in chat on 2026-10-30. Baseline:
`997a602c64b40b95c5ac5ba3a596dcac55baf9ef`. Implementation checkpoint:
`b2cfd8c`; test-harness corrections end at `2be0056`. The changes are also applied to the original working checkout,
preserving its unrelated edits. No issue is closed by this delivery.

## Supported route

The [official Trigger.dev MCP](https://trigger.dev/docs/mcp-introduction) runs
as a local CLI process. This Connection uses the documented HTTP API within
[ADR 0009](../adr/0009-remote-mcp-and-openapi-initially.md) and the existing
[catalog](catalog-contract.md) and
[upstream profiles](upstream-profiles-contract.md) contracts.

| Operation | HTTP request |
| --- | --- |
| List runs | `GET /api/v1/runs` |
| Retrieve run | `GET /api/v3/runs/{runId}` |
| Retrieve trace | `GET /api/v1/runs/{runId}/trace` |
| Trigger task | `POST /api/v1/tasks/{taskIdentifier}/trigger` |
| Cancel run | `POST /api/v2/runs/{runId}/cancel` |
| Replay run | `POST /api/v1/runs/{runId}/replay` |

The definition links each operation's official documentation. Scalar bracketed
query names preserve Trigger.dev's documented pagination/filter encoding without
adding `deepObject` serialization to the adapter. Pagination requires explicit
calls. Trigger accepts arbitrary JSON payload/context and a bounded subset of
options: idempotency key, delay and tags. Replay uses the original payload and
options without overrides. Task triggering and replay can repeat external side
effects; no request is retried automatically.

An [environment API key](https://trigger.dev/docs/management/authentication)
supports this complete tool set. Each intended project environment needs its
own key and Connection. Local labels do not establish provider identity. The
definition covers the cloud API and default environment branch; self-hosted
targets and branch headers require a reviewed local definition. Project setup
and deployment remain features of the official CLI MCP.

The dashboard offers Trigger.dev as **API tools** with its existing bundled logo
and removes its former unavailable card. No new transport, credential profile,
database schema or dependency is introduced.

## Verification

- `pnpm build`, `pnpm typecheck` (9 tasks) and `pnpm lint` (5 tasks) pass.
- `pnpm --filter @patchbay/cli test catalog.spec.ts --workers=1` passes 27/27.
- `pnpm --filter @patchbay/cli test trigger.spec.ts dashboard-appearance.spec.ts --workers=1`
  passes 4/4. Inspected desktop light/dark and mobile screenshots retain the
  supported app card and omit the unavailable duplicate.
- The original working checkout independently passes build, typecheck, lint and
  the same 4/4 focused tests alongside its existing dashboard changes. Its QA
  images are retained under `/tmp/patchbay-trigger-integration-qa/`.
- The single full `pnpm test` run at `b2cfd8c` finished with **527 passed,
  2 failed and 9 skipped** in 50.7 minutes. The Trigger.dev case passed.
  The two failures and their preserved contexts are described below; this is
  not a passing full-suite result.
- After the test-only corrections at `2be0056`, typecheck (9 tasks), lint
  (5 tasks) and `pnpm test:build-cache` (1/1) pass. The cache regression verifies
  the public Owner journey after both a cold build and a fresh frozen install
  that restores every build task from cache.

### Full-run findings and follow-up

The interrupted-installation test exhausted its enclosing 30-second timeout
across nine cold starts and recoveries. Commit `f5d990e` gives that multi-command
test a 90-second aggregate budget while retaining each five-second readiness
observation. Its original failure context is preserved in
`patchbay-trigger-full-initial-failure.md`.

The recovery write-fault fixture allowed two measured startup WAL spans, which
became too generous after the bundled catalog grew: the recovery succeeded
instead of encountering the intended write fault. Commit `f5d990e` limits this
case to one calibrated span because recovery has no preliminary refresh fence.
The existing assertions still require the recovery warning, failed write,
preserved password/session and rejected replacement password. Its original
failure context is preserved in `patchbay-trigger-full-recovery-failure.md`.

Both affected cases pass three serial repetitions each (6/6). Recovery took
29.7–29.9 seconds, so `2be0056` also gives its multi-command test a 90-second
aggregate budget, retaining individual observation bounds. Two concurrent
repetitions then pass (2/2, 30.8 seconds each). Production code is identical to
`b2cfd8c`; the full suite was not repeated after these fixture-only changes.

The new test forks the actual bundled definition through public management,
changes only its two destination URL fields to a controlled loopback service,
and creates Connections through the normal preview/confirmation flow. A normally
enrolled consumer invokes all six operations. Assertions cover exact accepted
method/path versions, pagination/filter encoding, nested payload and idempotency
forwarding, trace JSON, separate environment credentials, secret-free guidance,
and zero upstream dispatch for invalid input or a live permission removal.

The expected initial REDs were a missing catalog definition and the old
unavailable app card. Initial typechecking caught two test typing errors, fixed
before the passing checks. Logs remain under `/tmp/patchbay-trigger-*.log`.
QA images are retained under `/tmp/patchbay-trigger-qa/`.
The full-run log, original failure contexts and follow-up logs are also retained
in the original checkout's ignored `release/evidence/trigger-connection-2026-10-30/`.

[Standards](reviews/trigger-connection-standards.md) and
[Spec](reviews/trigger-connection-spec.md) finish clear on supplied checkpoint
source. The reviewer sessions lacked filesystem/tool access; these are text
reviews, not independent checkout execution. Root ran the actual checks.

## Scope

This delivery adds a reusable built-in Provider Definition. It does not configure
a personal account or create a Trigger.dev Connection. The initially opened
personal setup form was closed without saving after the Owner clarified that
scope. Existing Connections and Access Group grants are unchanged. No real
account authorization or real task execution is claimed.

## Native installation on port 7331

On 2026-10-30 the Owner explicitly requested installation on the existing
service. A source snapshot was assembled with a frozen offline install and
`pnpm release`, without overwriting the running package during assembly.
Compared with the previous release, CLI, runtime, contracts and utilities are
byte-identical. Shared-service JavaScript changes are limited to the new
Trigger.dev definition and its catalog entry; the dashboard also removes the
unavailable card. All 1,241 dependency links stay within the package.

The packaged CLI passed all four Trigger.dev and dashboard appearance cases
using `PATCHBAY_TEST_CLI` (31.1 seconds). The service was stopped, installation
data copied privately, the previous release retained, and the new package
started at the same stable path. An initial snapshot attempt failed because its
empty destination already existed; the previous release restarted safely.
The corrected snapshot and installation then succeeded.

Native status reports installed, loaded, running and ready. Loopback and
tailnet HTTPS readiness pass. The installation ID
`848fedaf-c07d-4b09-a590-a9ec625158fa`, creation time and service configuration
are unchanged. The authenticated live app catalog shows nine available apps,
including bundled Trigger.dev with setup `environment-rest`; the sidebar
still shows 11 Connections and one Access Group. No Connection was created.

Build/test logs, comparison, native receipts, prior release and live screenshot
are retained in ignored
`release/evidence/trigger-runtime-2026-10-30T17-05-09-816Z/`.
The private stopped-state snapshot is
`~/.patchbay-upgrade-snapshots/trigger-runtime-2026-10-30T17-05-09-816Z/`.
The canonical release archive matches the installed package, SHA-256:
`82c246feacdbc1c1a264f30a7a18a8c74a3b5eb2686a1315d8b66d802d675388`.
