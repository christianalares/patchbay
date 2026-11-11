# T4 — named remote MCP Connections (#13)

Baseline: `9be0ecdbcfb722bf513766836209b8a0b07d62d5`, verified clean in the assigned isolated worktree. Node `24.21.0`, pnpm `12.6.0`; effective full access, approval never. Read live [#13](https://github.com/christianalares/patchbay/issues/13), parent [#1](https://github.com/christianalares/patchbay/issues/1) and comments, native blockers #11/#6 (closed), the repository guides, D1/D2/D4/D5 and accepted ADRs. Followed the required implement, TDD and code-review skills from the local `ai-skills` checkout. No tracker writes, push, PR, integration or cleanup belong to this worker.

## Delivered slice

Shared Connection services enforce verified Owner authority and input validation behind Start, browser-authenticated Hono routes, and the stopped-server CLI. They create, list, inspect, revision-check edits, probe, and remove named remote MCP Connections. Immutable UUIDs distinguish same-provider Connections and observed upstream tool keys. Target revisions and canonical definition fingerprints distinguish changed definitions; display renames retain identities. Failed/incomplete discovery marks previous observations unavailable. This is Owner probe inventory, not consumer discovery or dispatch.

Initial profiles are no authentication, opaque Bearer, and one fixed named header key. Secrets use AES-256-GCM with fresh nonces and installation/purpose/Connection/target/header/generation binding. There is no reveal API. Blank secret retains an unchanged binding; changed bindings require replacement. A rejected credential is durably blocked until explicitly replaced. Local deletion erases the saved credentials and is not remote revocation.

The CLI takes bounded JSON through explicit `--input-stdin`, requires a current Owner password per command, reserves the shared persisted password-attempt budget before Better Auth's public verifier, and establishes command-local durable Owner ID/generation/epoch authority. It uses the same private installation/key and exclusive lock. It creates no cookie, token or profile. [README](../../README.md#remote-mcp-connections) and `patchbay --help` document the grammar; #22 retains online bearer transport.

The exact MCP client/core `2.3.1` uses pinned modern `2026-07-28` or one explicitly selected supported legacy revision. Discovery has a ten-second deadline, separate cumulative 4 MiB wire/decoded-response bounds, 32 pages and 2,000 tools, repeated-cursor denial, no redirects/retries or incoming header passthrough. Targets require explicit public/internal authority; validated DNS addresses are pinned to the actual request with normal TLS verification. Metadata, link-local, special and mapped addresses are denied, including canonical/expanded AWS and GCP IPv6 metadata. Credentials require HTTPS or explicit internal plaintext acceptance.

Schema preparation and canonical fingerprints run in at most two same-process workers with 64 MiB old-generation limits and one-second jobs. The bounded schema profile rejects unsupported keywords/references/cycles/header mirrors and quarantines unsupported/ambiguous tools. Workers receive definitions and non-secret binding metadata, never credentials/database state. This does not implement upstream OAuth, OpenAPI, catalog, Access Groups, consumer invocation, Activity or backup.

The dashboard groups distinct named Connections under their Provider and uses registered Query/mutation/Start factories, shared browser-safe validators, a dedicated TanStack form and container, generated Base UI/Mira primitives, Lucide registry icons and separate pushmodal registries. Failed server submissions retain values, including entered credential secrets. Successful writes close overlays and refresh registered queries; lost Owner authority clears protected content and overlays.

## Public red/green evidence

Tests use the built CLI/server, temporary durable state, public HTTP/Start/browser operations and controlled HTTP fixtures; no database rows or internal mocks are assertions.

- Create/restart tracer: RED `COMMAND_INVALID`; GREEN password-verified stopped CLI create appears under the same ID through authenticated HTTP after restart.
- Independent credentials/probe: RED initial credential profiles rejected; GREEN distinct Bearer/header account markers reach only the selected Connection across stopped CLI and restarted HTTP probes; wrong password sends no traffic.
- Edit/remove: RED absent management route; GREEN retained versus explicitly replaced credentials, stale revision denial, inspect and deletion across CLI/HTTP.
- Browser: RED absent Add Connection action; GREEN retained denied-target name/secret, explicit internal/plaintext save, inspect, real probe, edit/removal, and logged-out replay of the actual Start probe request denied before traffic.
- Metadata: RED internal AWS IPv6 target was saved; GREEN canonical and expanded forms denied before traffic.
- SSE depth: RED a deep multiline event was accepted; GREEN joined event data is checked before SDK parsing.
- Schema quarantine: RED inherited JSON Pointer and credential-header mirror were available; GREEN both are quarantined while a supported sibling remains available.
- Upstream authentication: RED rejection lost its category and could be retried; GREEN safe reconnect category, durable blocked credential and no second upstream request until replacement.

Additional public regressions cover shared browser/CLI limits across restart, running-installation lock denial, no-auth and all selected legacy revisions, public DNS/private/metadata/mapped targets, plaintext and reserved header denial, Origin/consumer-header denial, malformed/redirect/oversize/compressed/cyclic-page failures with zero invocation/retry, stable IDs/fingerprints and changed definitions, deadline/capacity release, bounded held-upstream shutdown, and deletion winning before a later discovery handoff.

The #12 cross-feature recovery regression preserves two Connection IDs/configurations/static account credentials and Owner/installation IDs; every old cookie and password fails after local recovery/restart, while fresh Owner login probes both correct accounts.

## Visual inspection

Actual developer QA inspected [desktop](artifacts/t4-connections-desktop.png) and [mobile](artifacts/t4-connections-mobile.png) screenshots. Stable-state captures show the Connections list and mobile inspection/probe actions with wrapping IDs/URLs and reachable controls. Early animation captures were replaced after inspection. This is not #40 Owner acceptance.

Routine browser captures now use Playwright's ignored `testInfo.outputPath`; committed documentation images are selected QA artifacts updated intentionally. The full run exposed random fixture ports/IDs rewriting tracked images, so the capture paths were corrected after that run. A focused browser rerun passed without modifying either committed image; both retained images were inspected again.

## Checks and reviews

Frozen install, build, typecheck, lint and focused public cases passed during the vertical loops. The independent committed-source Standards/Spec reports and final combined verification are recorded below.

Primary component evidence: installed client/core 2.3.1 public types/source were checked for version selection, public `Client.request` paging, timeout/cancellation, transport fetch/header behavior and disabled fallback/reauthorization/reconnection. Public request paging avoids `listTools`' synchronous header scan and provider-text warning path. Consulted [MCP Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http), [Node HTTP](https://nodejs.org/docs/latest-v24.x/api/http.html), [Ajv security](https://ajv.js.org/security.html), and installed [pushmodal Base UI documentation](https://github.com/lindesvard/pushmodal). UI primitives were generated with installed shadcn `4.22.1` official registry.

## Initial independent Standards report

Reviewed commit `b5cb680a1d03dc982d2d2c0dae3a50d43e256f35` against `9be0ecdbcfb722bf513766836209b8a0b07d62d5` using `git diff 9be0ecdbcfb722bf513766836209b8a0b07d62d5...HEAD`. Actual shell access/pwd verified; clean checkout; one commit, `b5cb680 feat(connections): manage and probe remote MCP Connections (#13)`; nonempty 54-file diff. Inspected committed services, adapters, contracts, dashboard, tests, migrations and documentation. No edits or tests run.

Documented breaches:

- **Error convention:** `packages/services/src/connection-secret.ts:60–87`, `tool-preparation-worker.ts:192–233`, and `upstream-target.ts:272–294` use native catches for translation/quarantine without framework or cleanup requirements. `docs/agents/data-access.md:45–49` requires shared error-first `tryCatch`; `syncDepth` additionally recreates its tuple convention locally. Conversely, `upstream-target.ts:137–269` wraps a promise only to `if (error) { throw error; }`; the same rule requires plain propagation.
- **Multiline arrow bodies:** contrary to `docs/agents/code-style.md:8`, blocks/returns are absent in `packages/contracts/src/connections.ts:9–12`; `packages/services/src/connection-secret.ts:30–43`, `connections.ts:255–262`, `tool-preparation.ts:59–65`, `tool-preparation-worker.ts:144–147`, `upstream-target.ts:138–264`; `apps/server/src/components/connections/remove-connection.tsx:42–51`; `apps/server/src/routes/_protected/connections/index.tsx:78–81`; and `apps/cli/tests/connections.spec.ts:91–106,764–780,865–874`.
- **Awaited intermediates:** `apps/server/runtime/start.ts:183–185` nests `await ...probe(...)` inside `c.json`; `packages/services/src/owner.ts:228` immediately negates an awaited verifier. `apps/cli/tests/connections.spec.ts` repeatedly accesses awaited values inline and nests fetching/parsing, notably `333,881–890,935–946`. These breach `docs/agents/code-style.md:7`.
- **Control associations:** `apps/server/src/components/forms/connection-form.tsx:118–147` renders `<FieldDescription>` without an ID/control association. Its select fields (`78–179`) also omit field errors/invalid state; credential guidance (`216–219`) is unassociated. `docs/agents/dashboard.md:25` explicitly requires these associations.

Fowler heuristics, not automatic violations:

- **Duplicated Code:** `apps/server/runtime/owner-adapter.ts:63–100` repeats authority/header rejection and `getSession` preparation in `currentOwner`/`authorize`.
- **Duplicated Code:** reserved-header predicates repeat in `packages/services/src/connections.ts:68` and `tool-preparation-worker.ts:124`, already differing at `"te$"` versus `"te"`.
- **Duplicated Code:** `apps/server/src/mutations/connections.ts:12–70` repeats `gcTime: 0`, request headers, unwrapping and identical `invalidateQueries(queryOptions.connections.list())` four times.

Tooling-enforced issues excluded; no Spec-axis conclusion.

## Initial independent Spec report

Two requirements are partially implemented:

1. **Cloud metadata denial misses GCP IPv6.** D5:50 requires: “Deny unspecified, multicast, link-local and cloud metadata destinations in both modes”. `packages/services/src/upstream-target.ts:55–68` permits internal `uniqueLocal` addresses and explicitly excludes AWS metadata, but permits `fd20:ce::254`, Google’s documented [IPv6 metadata address](https://docs.cloud.google.com/compute/docs/metadata/overview). Public CLI reproduction saved `http://[fd20:ce::254]/computeMetadata/v1` successfully; the AWS comparison correctly returned `TARGET_DENIED`. Deny the GCP address in normalized form, including DNS results.
2. **The cumulative response limit counts decoded bytes only.** D5:84 requires: “Count streamed/decompressed bytes before SDK buffering (including SSE comments/events and error bodies), bound headers, and abort at the limit.” At `packages/services/src/upstream-target.ts:207–225`, the counter receives decompressor output without separately counting incoming compressed bytes. A controlled public CLI probe accepted **4,400,279 wire-body bytes** containing concatenated empty gzip members plus valid MCP JSON; decoded responses totaled only **296 bytes**. The probe returned success with an available tool despite exceeding 4 MiB. Enforce cumulative bounds on both streams.

No additional missing CRUD/profile requirements or scope creep identified. Consumer invocation, upstream OAuth, OpenAPI, catalog and online bearer management remain appropriately deferred.

Reviewed `b5cb680a1d03dc982d2d2c0dae3a50d43e256f35`, with a nonempty 54-file baseline diff and clean status before/after. The agent used actual shell tools, read source/tests/contracts/guides, fetched live #13/#1 and blockers with the explicit repository, and reproduced both findings through built CLI/controlled HTTP fixtures in temporary installations. No source edits, installs, tracker writes or commits.

## Review corrections

The integrator separately checked parent #1 Implementation Decision 11 ([local mirror](v1-spec.md#implementation-decisions)) and identified the required Provider grouping. This was an additional parent-spec check, not an initial Spec-agent finding. A public browser RED could not find the shared Memories region; GREEN now shows two distinct named Connections under its Provider heading. Desktop/mobile captures were refreshed.

The Spec corrections each had a public RED/GREEN: canonical/expanded GCP IPv6 metadata now fails before traffic, and a gzip body with over 4 MiB of header overhead plus tiny valid decoded MCP JSON now fails `UPSTREAM_TOO_LARGE`. The fetch path separately budgets cumulative wire and decoded bytes, composes transport/parent cancellation, and cleans up DNS abort listeners. Response decoding/depth work has a focused module; errors never include upstream bodies.

Standards corrections use shared error-first handling where translation/quarantine is needed and ordinary propagation otherwise, explicit arrow blocks/returns, named awaited results, associated field guidance/errors/invalid state, and shared reserved-header/session-proof/mutation mechanics. No tooling rule was disabled. Initial review counts: Standards four documented groups and three judgment heuristics; Spec two findings. Follow-up results and final checks follow below.

## Standards follow-up at 7f48da1

The same independent reviewer verified clean `7f48da1f1b782bc528240ae82ca981565d3472b3`, the baseline and two-commit/nonempty 56-file diff through actual shell tools. No edits, installs, tests, commits or tracker writes.

**Outstanding documented breaches: none found.** All four initial groups were resolved in source: shared error handling/ordinary propagation; explicit arrow blocks and named awaited results; select/secret guidance associations; and shared session proof, reserved-header checks and mutation mechanics. The reviewer also inspected response/target separation, async credential reading, worker quarantine, Provider grouping, GCP cases and wire-size fixture against all twelve Fowler heuristics.

One nonblocking heuristic remained: **Mysterious Name** in the public denial test: `postResponse2` and `postResponse3` concealed missing-browser-proof and consumer-credential rejection cases. This was a readability suggestion, not a documented breach. The final correction names all three denial responses by their actual cases.

## Spec follow-up at 7f48da1

**Zero outstanding confirmed Spec findings at this checkpoint.** The independent reviewer verified both earlier requirements closed: normalized AWS/GCP metadata denial and separate wire/decoded budgets. Provider grouping satisfies parent #1 Implementation Decision 11, with two Connections below one Memories heading and visible mobile controls. No further missing initial-profile CRUD/CLI requirements, scope creep or incorrect implementation was identified; later consumer/OAuth/OpenAPI/catalog/online bearer features remained deferred.

The reviewer separately identified a source concern: async credential decryption sat between the service's probe admission check and reservation. Six pipelined authenticated public probes reached only two held upstream requests, so no public bypass was reproduced. D5's explicit two-worker bound remained enforced and is not a numeric T4 probe contract. The final correction moves the service's existing admission check immediately next to reservation after decryption. A new concurrent public HTTP regression was green before and after this source correction; it is supplementary capacity evidence, not a fabricated RED or consumer-capacity claim.

Actual shell tools verified the assigned worktree/refs and clean status, re-fetched live #13/#1/comments/blockers, read current source/contracts/tests and inspected both screenshots. The reviewer independently ran metadata/discovery cases: **2 passed in 6.4 seconds**. No source edits, installs, tracker writes or commits.

## Final independent Standards report

Reviewed `a876ae3b29b1b9da1977b03289e3c0ef33144a7b` against baseline `9be0ecdbcfb722bf513766836209b8a0b07d62d5`.

Actual shell access and assigned `pwd` verified. HEAD and baseline match; commit list contains `b5cb680`, `7f48da1`, and `a876ae3`. Required `git diff 9be0ecdbcfb722bf513766836209b8a0b07d62d5...HEAD` is nonempty: 56 files. Status remained clean and HEAD unchanged after inspection.

**Outstanding documented breaches: none found.**

- `packages/services/src/connections.ts:262–276` places the existing admission check after awaited decryption, with no await between checking capacity and reserving it.
- `apps/cli/tests/connections.spec.ts:1803–1885` exercises concurrent probes through public authenticated HTTP and held upstream responses. Assertions cover busy feedback, two upstream admissions, successful completion and discovery counts.
- `apps/cli/tests/connections.spec.ts:1568–1587` resolves the remaining naming heuristic with `foreignOriginResponse`, `missingBrowserProofResponse`, and `consumerCredentialResponse`.
- Source inspection and syntax scans found no regression of the previously corrected error, multiline-arrow or awaited-intermediate patterns. The delta leaves the corrected form associations and shared validation/session/mutation helpers unchanged.

**Outstanding Fowler heuristics: none actionable found** after considering all twelve against this delta and the previous findings. The test adds meaningful concurrency coverage without internal-service mocks or database assertions.

Delivery documentation preserves the earlier reports and distinguishes supplementary capacity evidence from a failing reproduction.

No edits, installs, tests, commits or tracker writes performed. Tooling-enforced issues excluded; no Spec-axis conclusion.

## Final independent Spec report

**Zero outstanding Spec findings.**

The admission concern is resolved in `packages/services/src/connections.ts:265–276`: after awaited credential decryption, the existing stopping/capacity check and reservation execute synchronously together. Durable Owner/Connection checks still run immediately before upstream handoff, and terminal cleanup releases admission.

The new public regression sends three concurrent credentialed probes against held upstream responses. It verifies one safe `SERVER_BUSY`, exactly two upstream admissions, and successful completion of those two probes after release. This is supplementary evidence; it does not establish a reproduced earlier bypass, RED result or consumer-capacity contract.

The DNS/browser denial test's response renames preserve its assertions. No relevant regression, missing requirement or scope creep found in this delta. The previously verified GCP metadata denial, separate wire/decoded limits and Provider grouping remain unchanged and closed.

Reviewed clean HEAD **`a876ae3b29b1b9da1977b03289e3c0ef33144a7b`**, with baseline **`9be0ecdbcfb722bf513766836209b8a0b07d62d5`** and commits `b5cb680`, `7f48da1`, `a876ae3`.

Actual shell tools verified the assigned worktree, both refs, clean status before/after and nonempty `BASE...HEAD` diff. Inspected the complete three-file follow-up delta and relevant surrounding source.

Independently ran the public DNS/browser-authority and concurrent-probe cases: **2 passed in 6.1 seconds**. `git diff --check` passed. No edits, installations, tracker writes or commits. Final full-suite/archive verification remains separate.

## Final verification

The final full suite ran against application/test source at `a876ae3b29b1b9da1977b03289e3c0ef33144a7b`. `pnpm test` passed all **54 public Playwright cases in 4.6 minutes**, then the fresh frozen-install cache regression: **1 passed in 25.3 seconds**, including cold-build and fresh-install cached-build public Owner journeys. Total command elapsed **303.62 seconds**. No failed, skipped or retried cases.

`pnpm install --frozen-lockfile` passed (up to date, 19 ms). `pnpm typecheck`, `pnpm lint`, and `pnpm build` passed; their final pre-suite runs used existing Turbo results and elapsed 0.09, 0.16 and 0.08 seconds respectively. The full suite additionally exercised restored builds through the dedicated fresh-install cache regression.

After the test-only screenshot routing correction, `pnpm typecheck` and `pnpm lint` passed again (0.39 and 0.27 seconds, one affected task executed in each); the focused browser case passed **1/1 in 6.6 seconds**. Application source remained identical to the reviewed/full-suite commit, so the full suite was not repeated for this output-path change. Same-axis committed-delta follow-ups and release evidence follow below.

## Screenshot-routing Standards follow-up

Reviewed `d0626167fbf50dfa3da41df20b8b6bd629aba998` against original baseline `9be0ecdbcfb722bf513766836209b8a0b07d62d5`.

Actual shell access, assigned `pwd`, refs and clean status verified before/after. The required original-baseline diff remains nonempty: 56 files, with commits `b5cb680`, `7f48da1`, `a876ae3`, and `d062616`.

**Outstanding documented breaches: none found. Outstanding Fowler heuristics: none actionable found.**

The complete delta since the previous review changes only the browser test and delivery record:

- `apps/cli/tests/connections.spec.ts:432,630,649` receives `testInfo` and routes both screenshots through `testInfo.outputPath(...)`. Assertions and application behavior are unchanged. `git check-ignore` confirms the resulting test-results location is ignored.
- `docs/design/t4-delivery.md` preserves prior reviews and records the full-suite commit separately from verification after the output-path correction.

The delta introduces no regression against the repository standards or any of the twelve Fowler heuristics. Application source and the previously cleared findings remain unchanged.

No edits, installations, tests, commits or tracker writes performed. Recorded test results were inspected, not independently rerun. Tooling-enforced issues excluded; no Spec-axis conclusion.

## Screenshot-routing Spec follow-up

**Zero outstanding Spec findings.**

The delta adds Playwright `testInfo` and routes both browser screenshots through `testInfo.outputPath`. Captures remain available as test artifacts while routine runs avoid overwriting committed QA images with random fixture IDs and ports. Browser actions and assertions are unchanged.

Application source and D1/D2/D4/D5 contracts are identical to the cleared `a876ae3` checkpoint. The earlier metadata, byte-bound, Provider-grouping and probe-admission corrections remain unchanged. No missing requirement, scope creep or incorrect behavior found.

Delivery documentation preserves the independent reports and distinguishes recorded full-suite results, focused verification and remaining release evidence.

Reviewed clean HEAD **`d0626167fbf50dfa3da41df20b8b6bd629aba998`** against original baseline **`9be0ecdbcfb722bf513766836209b8a0b07d62d5`**, including all four commits and the nonempty 56-file comparison.

Actual shell tools verified the assigned worktree, refs and clean status before/after. Inspected the complete two-file delta, Playwright configuration and ignore rules; confirmed capture outputs are ignored. `git diff --check` passed.

Re-fetched live #13 with comments/labels, relevant parent #1 content/latest comment and native blockers using explicit repository targeting. #13 and #1 remain open; #11/#6 are closed.

No additional tests or builds run for this output-routing delta. No edits, installations, commits or tracker writes.

## Release and extracted-runtime verification

`pnpm release` passed in **74.79 seconds** at `d0626167fbf50dfa3da41df20b8b6bd629aba998`. The application, package, lockfile and build inputs are identical to the reviewed/full-suite `a876ae3` commit; the intervening change only routes test captures and records evidence. Assembly deployed production dependencies with pnpm 12.6.0 and included the new MCP/Ajv/schema-worker runtime.

The retained archive is `release/patchbay-0.1.0-darwin-arm64.tar.gz` (**253,377,626 bytes**), SHA-256 **`c3637a907053e88655520f3951986720c89bda5c54ed4953807b1221b557f553`**. The integrator received its exact absolute path and source commit and will preserve it before worktree cleanup. The archive has not been published.

Extracted that archive into `release/t4-extracted-final/` and audited every symlink: **all 1,163 resolve within the extracted release**, with no missing target. Both server and CLI copies of `tool-preparation-worker.js` are present. The extracted `bin/patchbay --help` runs successfully.

With `PATCHBAY_TEST_CLI` set to the extracted CLI entry, the independent-static-credentials/restart and full dashboard management cases passed **2/2 in 12.0 seconds** (12.44 seconds command elapsed). These use controlled upstream traffic and the packaged server/dependencies/worker; no development installation packages are used by the launched runtime. Both tracked QA images remained unchanged.

README and this delivery record passed relative-file/anchor checks (15 and 4 references respectively), and `git diff --check` passed. The final evidence-only commit changes no reviewed application or test source.

This release was executed on Darwin arm64 with Node 24.21.0. Other platform archives were not assembled or claimed. Browser checks are developer QA; #40 Owner acceptance remains separate. Later consumer discovery/dispatch, upstream OAuth, catalog, OpenAPI and online bearer-management work remains with its assigned issues. This worker performs no tracker closure, push, PR, merge, deployment or publication.

## Integration verification

The orchestrator integrated the five worker commits onto `codex/v1-integration` as `6c82012`, `fa714ca`, `be3a222`, `0ccc1d4` and `abb5ba1`. Comparison with worker final `d89e51fb1170db8eb10bb4e5545bea495de88749` differs only in the orchestration ledger; reviewed application, test and release inputs are identical.

The integration checkout passed frozen installation, build (all five Turbo tasks restored from cache), typecheck and lint. Five selected public tests passed in **21.3 seconds**: independent static credentials after restart, IPv6 metadata denial, Connection preservation across Owner recovery, bounded/no-redirect discovery with stale-tool handling, and concurrent probe admission. `git diff --check` passed, and the initial changed-document check covered three Markdown files and 41 relative links.

The exact archive above was copied to the primary checkout's ignored `release/` directory, and its byte count and SHA-256 were verified before worker cleanup. An independent checker extracted that retained archive outside the repository, checked contained symbolic links, and exercised the packaged launcher, real SDK/schema probing, two independent credential profiles, restart and local Owner recovery. It passed with stable Connection IDs and usable provider credentials, rejected the old Owner session, and accepted replacement Owner login. No archive was published.

Earlier checker attempts were excluded: a Python-version-incompatible hash helper and an incorrect modern discovery fixture prevented valid checks. The helper and fixture were corrected before the passing run; application source was unchanged. The final checker used the pinned SDK's actual `supportedVersions` discovery response.
