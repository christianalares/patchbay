# T11 — Inspect metadata-only Activity with retention

Issue [#20](https://github.com/christianalares/patchbay/issues/20), under current
[spec #1](https://github.com/christianalares/patchbay/issues/1),
[D2](owner-access-contract.md), [D3](consumer-oauth-contract.md),
[D4](tool-policy-contract.md), [D5](upstream-profiles-contract.md) and
[ADR 0006](../adr/0006-client-controlled-interactive-confirmations.md).
ADR 0006's second paragraph explicitly establishes 30-day metadata-only Activity;
D4's reference is valid and is preserved.

Fixed baseline `d35c81c16491c45ae89477b71b142a8404857b64`; isolated managed checkout
`/Users/christian/.codex/worktrees/t11-activity/patchbay`. Actual zsh/cwd, clean exact
SHA, writable checkout, pnpm 12.6.0 and gh were verified before changes. Effective
full access/approval never, with no escalation. Read live parent/selected issue
bodies/comments, the sole closed native blocker #16, repository guides/contracts,
relevant ADRs and T4–T10 delivery records. Used the required implementation, TDD
and two-axis code-review skills. Root owns integration, push, PR/tracker, release
assembly, archive and next selection; this worker owns only this issue's commits.

## Delivered boundary

Shared Owner-only services validate bounded Activity filters and authenticated
keyset cursors. Thin Hono/Start adapters and the existing Management Credential
CLI transport use the same operation. Dashboard Query/server-function registries,
a dedicated TanStack filter form and existing generated Base UI/Mira primitives
provide the Owner page. It keeps edited fields and useful stale content through
ordinary failed refreshes, while lost Owner authority clears protected content.
No new UI primitive was needed. CLI supports readable and strict structured output,
private profiles and explicit remote targets; display labels are JSON-escaped in
terminal output.

Time, group/Client Authorization IDs, Connection/tool IDs, safe outcome/code,
duration, correlation ID and uncertainty form the original strict storage
allowlist. Four nullable call-time labels extend it, resolved through current
consumer authority and the same permission check; unavailable/guessed targets
receive no catalog label. Labels survive rename/deletion. Existing rows migrate
with null labels and stable IDs; no historical identity is invented. Consumers,
Enrollment Passwords and absent/stale Owner authority cannot query history.

The service returns at most 100 rows (default 50), newest first by time and ID.
Exact identity/outcome/correlation and inclusive UTC ISO time filters are shared
across entry points. Cursors bind parsed filters/page size, installation key/ID,
Owner ID/generation and authority epoch; each request rechecks live authority.
Keyset traversal avoids duplicate rows when times tie and does not promise a
concurrent-call snapshot. Unknown/duplicate/malformed filters and tampered or
mismatched cursors fail safely without echoing inputs.

Retention is exactly 30 × 24 hours from call start, expired at `startedAt <= now −
30 days`. Startup, call completion, authenticated reads and a 60-second background
sweep delete expired metadata. Reads additionally exclude expired timestamps;
a quiet installation needs no new invocation. Failed background cleanup logs only
a fixed safe category/message. This is logical row retention, not filesystem
secure erasure or operator-backup deletion.

T7's safe outcomes remain distinct: success, denied, intentional tool-error,
provider-error, cancelled, timed-out and unknown-after-dispatch. Dispatched
uncertainty and non-secret error correlation survive into history. No automatic
retry, execution recall or durable exactly-once journal is added. Unauthenticated
MCP requests have no invented group/client attribution. Search/describe content,
arguments, results, errors, cancellation reason strings and credential/header
payloads are absent from the record constructor and schema. No diagnostic export
or private-row test seam was introduced.

## Public RED → GREEN evidence

All behavior checks use a built running installation, temporary durable state,
actual OAuth browser consent/callbacks, public management/MCP/CLI/browser operations
and controlled HTTP upstreams. Assertions observe public responses and actual
fixture invocations, never Patchbay database rows or internal collaborators.

Genuine vertical logs under `/tmp/patchbay-t11-`:

- `red1.log` → `green1.log`: missing Activity GET returned 404; one actual permitted
  OAuth invocation became visible with required metadata (1/1, 3.9s).
- `red2.log` → `green2.log`: call-time labels were absent; snapshots survived target
  deletion and guessed tool IDs received no labels (2/2, 7.4s).
- `red3.log` → `green3.log`: both rows survived the exact 30-day boundary; the older
  now expires at that instant, a one-millisecond-newer row survives restart then
  expires without another call (1/1, 6.2s).
- `red4.log` → `green4.log`: `limit=1` returned three rows; bounded filters and signed
  keyset traversal now reject malformed/duplicate/mismatched queries (4/4, 17.6s).
- `red5.log` → `green5.log`: equivalent `.1Z`/`.100Z` instants returned 400 due to
  lexical comparison; parsed instants accept the exact range (1/1, 4.0s). Root
  identified the source concern; this worker reproduced it publicly before fixing.
- `red6.log` → `green6.log`: absent CLI failed; authenticated filtered metadata and
  safe invalid-input guidance pass (1/1, 5.1s).
- `red7.log` → `green7f.log`: missing Activity navigation; hydrated display,
  correlation filter, failed refresh/input retention, retry and viewport checks
  pass (1/1, 5.0s).

`types3.log` preserves a test-only exact-optional RequestInit error, corrected by
omitting absent signal. `build7.log`/`build7b.log` preserve Zod pipeline/issue type
errors; the form now translates through the shared list validator without broad
casts. `types7c.log` preserves an optional description association prop error,
corrected by omission. `green7d.log` records an exact-text locator that also
contained its child ID; `green7e.log` captured the Owner query instead of Activity.
The final browser harness identifies the actual Activity response by metadata and
checks its escaped label without excluding the adjacent ID. These are honest
intermediate failures, not passing gates or separate feature RED claims.

Supplemental outcome checks passed 2/2 in 8.9s (`outcomes1.log`): intentional tool
error, safe predispatch provider failure, validation denial, predispatch timeout,
modern cancellation before/after dispatch, correlation and uncertainty. Distinct
argument/result/error/header/credential/Owner/consumer canaries are absent from
public history, readable CLI and ordinary runtime logs. Fixture counters prove
only intended invocations and zero replay. Stored-data evidence is source/schema
allowlist inspection; no private-row assertion or forensic secure-erasure claim
is made.

The initial consolidated matrix passed 10/10 in 43.8s (`matrix1.log`), including
private CLI profiles, stale Owner sessions/credentials and Owner-generation cursor
binding. `boundaries2.log` passed the new tied-time pagination and dispatched-timeout
cases, but its added Start-read check expected 403 for bearer authority. The
established browser-only GET boundary correctly returns 401; the harness was
corrected without changing application authority. Final consolidated, independent
review and full root gate results follow after completion.

Clock control extends the existing test-owned external Node Date preload: frozen
instants and subsequent advancement affect real child processes/restarts. There
is no application-only clock hook, private DB manipulation, timer acceleration or
fake permission context. Background deletion is source-reviewed; exact public
exclusion/read/startup behavior is tested. Fixture checks do not establish real
providers/clients, platform/cloud/bot behavior or #40 Owner acceptance.

Primary references checked alongside installed Drizzle 0.45.4, Zod 4.6.7,
TanStack Form 1.33.5/Query 5.104.5/Start APIs and SDK 2.3.1:
[Drizzle select/keyset queries](https://orm.drizzle.team/docs/select) and
[Node 24 crypto](https://nodejs.org/docs/latest-v24.x/api/crypto.html).
The Query documentation fetch timed out; installed public APIs/types and existing
registered Query patterns supplied version-specific evidence. No dependency or
runtime integration was copied from an older reference project.

## Checkpoint checks and visual QA

The complete focused Activity matrix passed **12/12 in 51.1s**
(`/tmp/patchbay-t11-matrix-checkpoint.log`), including actual Start GET replay,
foreign-Origin/absent/bearer/stale-session denial, session-loss protected-content
clearing, dispatched-timeout uncertainty, every outcome and tied-time traversal.
The preceding sequential build passed five tasks/one cache hit (2.898s), typecheck
nine tasks/five cache hits (1.472s), and lint five tasks/one cache hit (183ms).
Logs are `build-checkpoint.log`, `types-checkpoint.log` and `lint-checkpoint.log`.
Existing nonfatal warning/informational diagnostics remain. Frozen installation
passed before the first RED; later final gates distinguish cached evidence.
No test overlapped build/type output mutation.

Selected hydrated [desktop](artifacts/t11-activity-desktop.png) and
[mobile](artifacts/t11-activity-mobile.png) captures were deliberately copied from
ignored Playwright `testInfo.outputPath` output and both actually inspected.
Filters, escaped labels, full wrapping IDs, outcome/duration/correlation and
pagination controls fit without horizontal clipping. SHA-256: desktop
`98db221b8091c4e0a258e6bc3165fb81e6d4984107b701e55bdaf8c0580a6595`, mobile
`a17fcb61c5f9501061119cb46a3fda5ccc79bc90c675420e5f73f839cd363146`.
Routine tests do not rewrite these tracked images. This is developer QA, not
Owner acceptance. Content/newline/fence/local-target and whitespace checks passed.

The clean committed checkpoint and two original independent review reports are
recorded below after both reports return. The full root `pnpm test` including
its existing cold/fresh-install cache regression must follow review/fixes;
focused evidence above does not claim that final gate has passed.
