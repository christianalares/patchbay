# T14 — Connect an OpenAPI-described service

Issue [#23](https://github.com/christianalares/patchbay/issues/23), under current
[spec #1](https://github.com/christianalares/patchbay/issues/1),
[D3](consumer-oauth-contract.md), [D4](tool-policy-contract.md),
[D5](upstream-profiles-contract.md), [D8](provider-routes-contract.md), and
ADRs [0014](../adr/0014-group-bound-consumer-oauth.md),
[0015](../adr/0015-tool-discovery-and-live-dispatch-policy.md),
[0016](../adr/0016-bounded-upstream-profiles-and-connection-credentials.md).

Fixed baseline `956a1e5121a0c11389d1250cda71167c8ed8a528`; assigned checkout
`/Users/christian/.codex/worktrees/t14-openapi/patchbay`. Actual zsh/cwd, clean exact
HEAD, Git, pnpm 12.6.0 and writability were verified first. Effective full access,
approval never and network access; no escalation. Read the entire standalone
worker handoff, fresh parent/selected bodies and comments, sole native blocker
#16 (CLOSED), repository guides/contracts/ADRs and prior delivery records. Applied
the exact local implement, TDD/workflow/tests/mocking and code-review skills.
Root owns primary/integration, push, PR/tracker, packaging/upgrade, archival and
next selection. This worker changes only this bounded issue's checkout.

## Delivered boundary

Named Connections select the existing remote MCP adapter or the new OpenAPI
adapter. Shared Owner services apply strict JSON descriptions and current
revision checks behind the raw management upload, dashboard and authenticated
online/profile/stopped-local CLI. Failed imports leave the working definition
intact; browser failures retain input. Supported siblings remain available while
unsupported operations retain safe Owner-visible reasons. No operation is invoked
by import or probe. [README grammar](../../README.md#openapi-connections) records
settings, exact operation security overrides, raw upload and CLI forms.

Raw UTF-8 documents have a separate 4 MiB intake. Ordinary management/Start/CLI
JSON remains 16 KiB. A bounded-worker parser rejects duplicate dictionary keys,
nonfinite numbers, unpaired surrogates and malformed JSON before ordinary parsing
could erase evidence. Local reference expansion, OpenAPI 3.0 nullable/exclusive
normalization, schema allowlisting/compilation, canonicalization and fingerprints
use the same installation-wide two-worker, 64 MiB, one-second boundary as MCP.
Workers receive definitions and non-secret setup, never saved credentials or DB
state. Expanded schemas, combinators, runtime values and responses retain D5's
byte/node/depth bounds; no unbounded work queue or main-loop schema compilation.

GET/POST/PUT/PATCH/DELETE map declared path/query/header/JSON-body arguments only.
Unknown members, unsupported serialization, credential shadowing and route escapes
fail before native dispatch. Exact path keys and uppercase methods define distinct
upstream identities independently of operationId. Operation metadata and semantic
schema/mapping/target changes enter fingerprints; UUID/tombstone/approval behavior
uses the existing observation service. Applied per-operation security selections
include an explicit no-auth choice; authenticated Connections omit saved secrets
on those operations. Unsupported/uncovered branches never fall back to no-auth.

Generated requests append paths to the saved base path, use the existing
DNS/address validation and pinning, bounded wire/decoded response reader and
single native HTTP(S) request. The same coordinator rechecks current consumer,
grant, tool/definition, Connection, credential, deadline/cancellation and policy
revisions after DNS immediately before native handoff. It releases before waiting
for the response. Denial-first causes zero invocations; dispatch-first work may
finish once. Redirects, retries, automatic pagination, response-link fetches and
incoming Owner/consumer/cookie/header passthrough are absent.

Exact status precedes status range and default. Declared JSON (including natural
scalars/null/arrays), plaintext and empty 204 use the existing MCP projection.
Missing media/status, malformed/schema-invalid/oversized results and non-2xx
responses give safe errors with dispatched uncertainty and no partial payload or
response headers/cookies. Existing credential rejection, admission/cancellation,
five-second shutdown and metadata-only Activity paths remain shared.

## Genuine public RED → GREEN evidence

Every case uses a built installation with temporary durable state, actual public
Owner/CLI/browser/OAuth/MCP operations and controlled HTTP fixtures. Assertions
inspect public responses and fixture method/URL/headers/body/invocation counts;
there are no private-row assertions, internal service mocks or application-only
hooks. Final DNS races preload only the external Node DNS boundary.

Logs under `/tmp/patchbay-t14-` preserve these verticals:

- `red1.log` → `green1.log`: OpenAPI settings rejected 400 → imported, granted,
  browser-enrolled, searched and invoked one exact base-path GET; 1/1, 4.3s.
- `red2.log` → `green2.log`: duplicate-key import accepted → strict lexical
  rejection plus retained applied definition; 2/2, 8.1s.
- `red3.log` → `green3.log`: local reference left tool unavailable → OAS 3.0
  nullable/exclusive semantics with stable identity and ambiguous-path rejection;
  3/3, 12.2s.
- `red4.log` → `green4.log`: POST absent → distinct GET/POST keys, exact repeated
  and comma query/header/null serialization, zero route-escape/unknown dispatch;
  4/4, 18.6s.
- `red5.log` → `green5.log`: protected operation exposed without matching setup →
  explicit branch/profile isolation for independent Bearer/header Connections;
  1/1, 5.0s.
- `red6.log` → `green6.log`: absent CLI flags → authenticated raw-file import and
  stale-revision guidance; 1/1, 5.3s.
- `red7.log` → `green7b.log`: absent Connection-type UI → hydrated import with
  retained failed document; 1/1, 5.9s. `green7.log` records an actual failed attempt:
  a strict receipt parser rejected extra safe summary fields; the receipt now
  projects the required identity/revision.
- `red8.log` → `green8.log`: operation override settings rejected → explicit mixed
  authenticated/no-auth operations with no saved credential on no-auth; 1/1, 4.5s.
- `red9.log` → `green9.log`: foreign advertised server accepted → exact configured
  server authority and quarantined unsupported siblings; 9/9, 40.2s.
- `red10.log` → `green10.log`: parameter-description change retained Selected
  approval → stable ID, changed fingerprint and denied stale approval; 1/1, 4.3s.
- `red11.log` → `focused1.log`: long OpenAPI path discovered but not callable →
  adapter-specific worker identity validation, preserving MCP's 128-name limit.
- `red12.log` → `focused2.log`: malformed required flags silently weakened an
  operation → quarantine without exposing weaker arguments; 25/25, 2.1m.
- `red13.log` → `final-focused.log`: consumer describe omitted the current output
  contract → logical output schema and exact status/media schema alternatives;
  6/6, 27.9s, also covering modern values, long identities and hydrated import.

`focused1.log` passed 23/23 in 1.9m. Supplemental `extra1.log` passed 7/8, 42.7s:
its reset case used an incorrect fixture URL and parsed the returned HTML. After
correcting only that harness URL, `extra2.log` passed 7/7 in 42.2s, including all
five final-DNS mutations, wire/decoded limits, cancellation/shutdown and adversarial
worker overflow/readiness. No false reset RED or application fix is claimed.
Additional coverage includes exact/range/default results, no-retry provider/auth
errors, unknown IDs, read-only classification, dispatch-first completion, separate
large-document intake, source schema quarantine, same-provider isolation, private
profiles, stopped CLI, normal restart and local Owner recovery.

Pre-review `checkpoint-focused.log` passed 3/3 in 13.5s, including output describe
and existing remote MCP compatibility. Typecheck passed 9/9 (4 cached), 3.447s;
lint passed 5/5 (4 cached), 123ms. Existing baseline lint advice remains unchanged.
The final import layout build passed; its hydrated browser rerun passed 1/1 in
6.1s (`qa2.log`). These focused checks do not replace the post-review root gate.

## Inspected dashboard QA

Selected images were copied immediately from ignored Playwright
`testInfo.outputPath` output and actually inspected with the image tool:

- [Desktop, 1440×1000](artifacts/t14-openapi-desktop.png): readable Connection
  inspector, exact generated identity, probe state and available actions.
  SHA-256 `6a36a276c46e12c6f30aa8a07b6a77a7911bce398017a5b6008491656b42f8fe`.
- [Mobile, 390×844](artifacts/t14-openapi-mobile.png): retained rejected document,
  safe error, heading/label and both Apply/Cancel actions visible. The textarea
  scrolls within a bounded height. SHA-256
  `c6dd51bacb38697b68c2acb40d5c6708bc217b617717b17bc4a0ae1402a98571`.

The first mobile capture exposed an expanding textarea that scrolled the heading
away and partly clipped Cancel. A consumer-level bounded textarea height fixed
that actual QA finding; the selected rerun images show the correction. These are
developer QA, not Owner acceptance.

## Component evidence and acceptance limits

Consulted official [OAS 3.1.1](https://spec.openapis.org/oas/v3.1.1.html),
[OAS 3.0.4](https://spec.openapis.org/oas/v3.0.4.html),
[Ajv options](https://ajv.js.org/options.html),
[Node 24 workers](https://nodejs.org/docs/latest-v24.x/api/worker_threads.html),
and [shadcn textarea](https://ui.shadcn.com/docs/components/base/textarea).
Used installed pinned public APIs; the Base UI/Mira textarea was generated through
installed official shadcn 4.22.1, with no new runtime dependency. Strict document
parsing is local bounded worker code, not a tolerant parser dependency.

Upstream OAuth #24, catalog/setup/provider journeys #25–#30 and real accounts
#37/#38 remain separate. Fixtures, CLI/browser developer QA and source checks do
not establish provider accounts, real client interoperability, cloud reachability,
packaged platform behavior or Owner acceptance. Root owns separate final-package
and retained-T12 upgrade evidence. Final review reports, exact source commits,
selected inspected QA and the complete post-review root gate follow below.

## Independent review and corrections

Clean committed checkpoint `0f26d68a5c44081df55762b50b78285cb8351903`
(`feat: connect bounded OpenAPI services (#23)`) resolved the exact baseline and
nonempty three-dot diff. Exactly two fresh actual-tool read-only reviewers ran in
parallel against that pin. The checkout stayed unchanged until both originals
returned. Their reports are preserved verbatim, separately:

- [Standards original](t14-review-standards-original.md): one P3 handled-error
  convention finding in the DNS sentinel poll; no production-source violation or
  actionable Fowler smell.
- [Spec original](t14-review-spec-original.md): one P1 assembled dot-segment
  routing finding and two P2 findings, explicit-null security fallback and JSON
  numeric overflow being changed to null.

`review-red.log` reproduced all three behavioral failures against the unchanged
application. Corrections were then verified sequentially:

- `review-path-green.log`: 1/1, 4.3s. Validate the assembled path segments before
  constructing a URL; an empty suffix cannot turn an approved template into a
  normalized sibling route. A safe suffix still invokes the exact route once.
- `review-security-green.log`: 1/1, 4.0s. Distinguish absent security fields from
  present malformed values. Both root and operation `null` requirements make
  affected tools unavailable without falling back to no-auth.
- `review-number-green.log`: 1/1, 4.6s. The shared bounded-value walk rejects
  nonfinite numbers before worker validation or result serialization, including
  nested unconstrained JSON. Failures remain safe and do not retry invocation.

The DNS poll now uses `tryCatch`, tolerates only the expected `ENOENT` sentinel
state, and propagates other filesystem errors. Fix typecheck passed 9/9 (6 cached),
1.637s; lint passed 5/5 (3 cached), 387ms. `review-fix-focused.log` passed 10/10 in
48.7s, covering all five final-DNS mutation races, modern JSON values, describe
schemas and the three review regressions.

Committed corrections are `261c71011f60e168f708d5df908035462b0c09ff`
(`fix: close OpenAPI review edge cases (#23)`). Both same-axis reviewers performed
actual-tool read-only followups over the exact checkpoint-to-fix delta, retaining
their original obligations. [Standards followup](t14-review-standards-followup.md)
and [Spec followup](t14-review-spec-followup.md) are preserved verbatim. Each
confirms its original findings addressed and zero new findings.

## Complete post-review gate

The final whole root `pnpm test` ran after all review fixes and both followups,
against clean committed `346850cfa3262b36439890d49737497e874cbeaa` (`docs: preserve T14 review confirmations
(#23)`). No runtime/build/output mutation job overlapped it. It exited **0**;
complete output is `/tmp/patchbay-t14-full.log`, SHA-256
`4723d5d94a395199f4707c2f60e715010bb31985b078a7bcb403dc5c104220f1`:

- **293/293 public runtime cases passed**, 25.1m, including all 29 new OpenAPI
  cases and the three review regressions. Turbo reported 6/6 successful tasks,
  4 cached, 25m4.292s; cached build logs are not fresh execution evidence.
- The root command then ran the existing cold/fresh-install cache regression:
  **1/1 passed**, 26.866s, zero failures/cancellations/skips. It verified all five
  cold build tasks as MISS and the public Owner journey, then removed dependency
  and build outputs, performed another frozen install, verified all five restored
  build tasks as HIT and repeated the public Owner journey successfully.

The initial frozen install passed in 2.2s (`/tmp/patchbay-t14-install.log`).
The available build, final fix typecheck/lint, meaningful
focused cases and full gate all passed. Earlier actual REDs, the failed receipt
attempt, reset harness mistake and first mobile QA issue remain recorded above;
no failed gate was hidden or reclassified. No code changed after the reviewed
fix commit; later commits only preserve evidence. README and this delivery's
relative links, Markdown content, selected image hashes and `git diff --check`
were checked before the final evidence commit: six Markdown files, 42 relative
links and the existing absolute review locations passed. Implementation and
review commits, in order:

1. `0f26d68a5c44081df55762b50b78285cb8351903` — bounded adapter, public tests,
   README, generated migrations/primitive and inspected QA checkpoint.
2. `261c71011f60e168f708d5df908035462b0c09ff` — all original review corrections,
   genuine public regressions and preserved original reports.
3. `346850cfa3262b36439890d49737497e874cbeaa` — preserved exact-delta
   confirmations and review evidence.

This completes the bounded implementation slice for root integration. It does
not close parent #1 or separate package/upgrade, real-provider/client/platform
and Owner acceptance gates. Root owns those checks and all tracker/push/PR work.

## Integration and exact release

Root integrated the four ordered worker commits through
`ff04e56e737fe5efc67bd7d5dcb5a6eacbb7a0f1` as `e2c8d17`, `484f8c4`,
`e384b49` and `828f21aed8d08ecce3e06657ee2f72a7a7995b9f`. Comparing complete
trees found only the root selection ledger different; application, test,
dependency, script and release inputs exactly match the reviewed/tested source.
Root read all four preserved review reports. The 57,690-byte final gate log has
SHA-256 `4723d5d94a395199f4707c2f60e715010bb31985b078a7bcb403dc5c104220f1`.
Its file capture window was 25m31.302s; this is separate from the runner timings
above, not a separately measured whole-command wall time. An actual process
audit found no remaining worker runtime/build/test job before root checks began.

Sequential root frozen installation, build, typecheck and lint passed. Turbo
reported all five build tasks cached (97ms), all nine type tasks cached (12ms),
and all five package lint tasks cached (12ms). The root Biome check freshly
checked 214 files in 90ms, with the existing one warning/two informational notices.
Cached log replay is not fresh build/check execution evidence.

`pnpm release` passed in 79.017s. Root immediately retained the exact archive at
`release/evidence/t14-261c710/patchbay-0.1.0-darwin-arm64.tar.gz`:
**261,366,752 bytes**, SHA-256
`9439d01d704ab02a1be43c19cb869447cc5d400555ccbd9e5309c535f3b66faf`.
The original/copy size and chunked hash match. Metadata and phase logs are
`/tmp/patchbay-t14-root-archive.json`, `/tmp/patchbay-t14-root-checks.json` and
`/tmp/patchbay-t14-root-{install,build,types,lint,release}.log`.

The integrated selected QA files match the exact inspected hashes above.
Working-tree whitespace checks pass. Baseline-to-final `git diff --check` reports
only two intentional Markdown two-space hardbreaks at lines 3–4 of the verbatim
original Spec report; that original is preserved unchanged, with no application
whitespace findings. Extracted-package and retained-T12 upgrade checks follow
sequentially and retain their own results.

All **29/29 OpenAPI cases passed against the exact extracted final archive** in
2.4m (whole extraction/link-check/run/cleanup phase 190.488s). All 1,241 symbolic
links resolved inside the private extraction. Coverage includes the hydrated
dashboard/CLI paths, independent credential profiles, exact serialization and
results, final-DNS live denial, bounded work/shutdown, restart/Owner recovery and
all three review regressions. The private extraction was removed successfully.
Raw output is `/tmp/patchbay-t14-root-packaged.log`; phase metadata is
`/tmp/patchbay-t14-root-public-checks.json`.

The complete **retained-T12-to-T14 launcher/browser/consumer/OpenAPI upgrade
passed** in 131.168s on its first run. The retained old archive's SHA-256 was
rechecked as `ac9eb8a7e3db1718273f7bb6f2f2eac6526802af35720d96e8f01206aa35fb5f`.
The verifier created two independently credentialed MCP Connections, two groups,
three browser authorizations (including shared client ID), exact legacy history
and a private consumer CLI profile on the old release. After switching to the
new launcher, old access/rotating-refresh credentials, IDs and history remained
usable. The same profile continued through Owner recovery and another server and
consumer restart without enrollment.

In that same upgraded installation, public management created and imported a
new explicitly secured OpenAPI Connection. The existing profile discovered and
called its exact base-path route before and after another restart and Owner
recovery; the saved adapter, operation security override, encrypted credential,
tool identity and fingerprint remained intact. Fixture counters recorded exactly
**seven MCP plus three OpenAPI intended calls**, **zero denied dispatches** and
**eleven metadata-only history rows**, with no cookies or foreign credentials.
Legacy rows retained their exact IDs/labels, and request/result canaries were
absent from Activity. The driver used no controlled clock; expiry/concurrency are
covered by the separate package cases. No verifier correction or rerun was
needed. Raw output is `/tmp/patchbay-t14-root-upgrade.log`; the successful private
upgrade directory was removed. The sequential public-check command exited zero,
with no owned runtime/build/test process left before the next worker starts.

This verifies #23's bounded implementation and package/upgrade behavior. Actual
provider/client/platform and Owner acceptance remain their published issues;
parent #1 remains open. Root owns tracker closure/readback and managed archival.

## Tracker and cleanup readback

Issue [#23 is CLOSED](https://github.com/christianalares/patchbay/issues/23#issuecomment-6379368966)
with all three criteria checked, zero unchecked and readiness removed; state,
body, labels and closure evidence were read back from GitHub. Draft PR #42 is
OPEN with the verified integration and updated OpenAPI scope. Parent #1 and
remaining implementation/real acceptance issues remain open.

The single managed archive request completed: artifact
`01a16bf9-9786-7be1-a0ce-eaab77ec3bab` is `archived_worktree`, and an independent
filesystem check confirmed the T14 checkout removed. Exact root release,
committed QA/reports, ordered worker commits and raw logs were preserved first.
The older T13 queued cleanup remains unconfirmed; it is not retried here.
