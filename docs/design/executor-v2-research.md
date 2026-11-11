# Executor v2: lessons for Patchbay

Research date: 2026-11-11. Recommendations only; this note does not change accepted scope, ADRs, contracts, or issue readiness.

## Recommendation

Keep Patchbay's architecture. The useful changes are a focused discovery improvement, better diagnostics, and a small adapter refactor. Measure preparation costs before adding a bounded schema cache. Executor v2 does not establish a reason to rewrite Patchbay or adopt an app execution platform.

| Order | Proposed change | Kind of work | Decision boundary |
| --- | --- | --- | --- |
| 1 | Keep healthy Connections searchable when another fails; refresh with bounded concurrency | Discovery behavior and scheduling | Revise D4's current failure behavior before implementation |
| 2 | Rank multiword queries across provider, Connection and tool text | Search behavior | Revise D4's literal matching, ordering and cursor contract |
| 3 | Add safe failure phases, recovery actions and preparation timings | Diagnostics | Keep metadata-only retention; settle additional stored/exported fields |
| 4 | Centralize the existing adapters behind a small internal interface | Refactor | Preserve all current permission, credential, network and handoff checks |
| 5 | Reuse immutable preparation artifacts by exact revision | Measured optimization | Preserve D5's worker limits, current MCP refresh and invalidation rules |
| Later | Independent call batches; possibly code execution | New product capability | Separate decision; neither has an accepted v1 contract |

The order reflects observed code structure and user impact, not measured performance results.

## What was examined

- Official [website and documentation](https://executor.sh/docs), including MCP, accounts, approvals and tracing.
- Official [UsefulSoftwareCo/executor](https://github.com/UsefulSoftwareCo/executor) repository. Its default branch was `v2`; inspected revision: [`7070515299d9d647895c960ceafb5db86804a6dd`](https://github.com/UsefulSoftwareCo/executor/tree/7070515299d9d647895c960ceafb5db86804a6dd). Source was read from a shallow checkout; no Executor dependencies were installed or application code executed.
- Patchbay's current working tree, including uncommitted work, at HEAD `997a602c64b40b95c5ac5ba3a596dcac55baf9ef`: consumer discovery/dispatch, schema preparation, OpenAPI compilation, credential refresh, Activity, MCP translation and relevant test source.
- Patchbay's glossary, architecture/workflow guides, accepted discovery/upstream/confirmation decisions, and live GitHub [parent spec #1](https://github.com/christianalares/patchbay/issues/1). Client acceptance [#39](https://github.com/christianalares/patchbay/issues/39) and Owner acceptance [#40](https://github.com/christianalares/patchbay/issues/40) remain open.

This is source and contract research. Existing tests were inspected as evidence of intended coverage; their presence is not a test result from this research session. No runtime speed, real-provider interoperability, or general security certification is claimed.

## The significant v2 change

Earlier Patchbay research referenced Executor v1's integration/connection runtime. V2 centers on authored apps, reusable accounts, immutable executable versions, app data and background work. Its [README](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/README.md) and [domain model](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/CONTEXT.md) establish this broader direction. This is a product expansion, not evidence that every connection gateway needs the same architecture.

There is also a concrete documentation inconsistency: the README says agents receive two tools, while the [actual toolkit](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/packages/mcp/src/contracts/tools.ts#L22-L52) exposes `skills`, `search`, `describe`, `call`, `execute` and `resume` in model/browser mode, and five in native mode. The [MCP docs](https://executor.sh/docs/mcp) describe that larger surface. Use the pinned implementation when those accounts disagree.

## 1. Make discovery resilient across Connections

**Executor evidence.** Its catalog has a concurrency gate, catches failures per app, reports unavailable apps explicitly, and avoids rediscovering the same app repeatedly within an execution. Search can read a compact listing projection separately from loading full schemas. See [catalog scheduling](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/packages/mcp/src/implementation/execute.ts#L800-L883), [individual failure handling](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/packages/mcp/src/implementation/execute.ts#L1023-L1059) and [search/listing reuse](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/packages/mcp/src/implementation/execute.ts#L1202-L1257).

**Patchbay today.** [Consumer search](../../packages/services/src/consumer-tools.ts) refreshes grants serially at lines 319–339. A broad search skips a Connection requiring replacement credentials, but an ordinary network, timeout or preparation failure aborts the whole search. This follows the current [D4 contract](tool-policy-contract.md); it is an opportunity to change the contract, not a newly discovered violation.

**Proposed behavior.** A failed Connection contributes no cached tools, while healthy permitted Connections remain searchable. Return an explicit partial-discovery indication and bounded safe diagnostics for only those Connections the caller may know. A targeted failed Connection still returns its actionable failure. If none succeeds, return a failure rather than a misleading empty success. Authorization revocation, policy/storage failures and shutdown must still stop the request; do not catch every error and treat it as an upstream outage.

Use a small shared concurrency budget consistent with the two-worker preparation limit, cancellation, and the total request deadline. Unbounded `Promise.all` would merely turn serial delay into capacity failures. Pagination must bind the successful inventory and relevant revisions so partial results cannot silently mix snapshots.

**Verification seam.** Through public MCP, search two granted Connections while one fixture returns 503, hangs, or supplies an invalid inventory. Verify usable siblings, explicit incompleteness, no stale tools from the failed source, targeted errors, and no disclosure of an ungranted Connection. Repeat with revocation during held discovery and cancellation while work is queued.

Executor's committed [scale fixture](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/e2e/tests/mcp-catalog-scale.spec.ts#L24-L37) and [stalled-upstream assertions](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/e2e/tests/mcp-catalog-scale.spec.ts#L526-L585) cover 7,000 tools and eight unresponsive upstreams. Borrow the observable behavior cases, not its scale numbers as a Patchbay requirement.

## 2. Improve query matching before adding more discovery tools

**Executor evidence.** V2 tokenizes camelCase/snake_case and ordinary words, uses tool/router/input-property text, and ranks rows with BM25 while applying scope restrictions. See [term construction](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/packages/sdk/src/implementation/tool-search.ts#L23-L81) and [ranking storage](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/packages/sdk/src/implementation/tool-search-store.ts#L98-L127). Its SQL implementation is Postgres-specific; Patchbay does not need that storage choice.

**Patchbay today.** [Search](../../packages/services/src/consumer-tools.ts) lines 379–397 checks the whole query as one substring in each field independently and sorts by Connection/tool UUID. For example, `slack messages` can miss a tool where `Slack` is the provider label and `messages` appears only in the tool name or description. D4 deliberately specifies this simple initial behavior.

**Proposed behavior.** Match words across the permitted target's combined fields, weight names and exact matches, and use stable ID tie-breaking. Start with a simple deterministic scorer; adopt an index only if catalog measurements justify one. Filter by live policy before ranking and compute corpus statistics from permitted inventory so hidden tools cannot affect ranking. Keep immutable IDs and definition fingerprints for invocation.

Retain the schema-free search/full describe split. Executor's input-type previews are an optional context-versus-round-trip trade-off, not a necessary copy. Its [concise-search regression](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/e2e/tests/mcp-search-concise.spec.ts#L14-L45) is a useful model for testing page byte budgets and oversized schema summaries.

**Verification seam.** Add public search cases for multiword provider/tool queries, snake_case/camelCase, exact tool names, same-provider Connections, stable pagination and policy changes. Keep natural-language search distinct from any future semantic/embedding service.

## 3. Explain failures and latency without recording payloads

**Executor evidence.** [MCP diagnostics](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/packages/mcp/src/implementation/diagnostics.ts#L19-L120) project curated errors into code, phase, recovery, retryability and a request reference. [OAuth diagnostics](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/packages/sdk/src/implementation/oauth-diagnostics.ts#L1-L59) use fixed vocabularies rather than provider free text. [Invocation timing](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/packages/apps/src/implementation/invocation-timing.ts#L1-L52) separates upstream wait from runtime work. Its [privacy regression](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/e2e/tests/mcp-telemetry-privacy.spec.ts#L1-L76) seeds private markers and checks telemetry destinations.

**Patchbay today.** It already returns safe codes, a correlation ID, busy retry delay and `mayHaveExecuted` in the [MCP adapter](../../apps/server/runtime/consumer-resource.ts). [Activity](../../packages/services/src/activity.ts) records metadata with retention and access controls, and [existing tests](../../apps/cli/tests/activity.spec.ts) already check secret canaries. The gap is more precise explanation, not a missing logging system.

**Proposed additions.** Fixed phases such as credential preparation, discovery, schema validation, dispatch and result validation; curated recovery actions such as reconnect, review definition, retry discovery later, or inspect provider state; phase durations and cache hit/miss counts. A result-validation failure after dispatch must remain visibly uncertain. Never turn a diagnostic `retryable` flag into automatic tool replay.

OpenAPI already preserves per-operation unavailable reasons in [compilation](../../packages/services/src/openapi-definition.ts) and displays them in [Connection tools](../../apps/server/src/components/connections/connection-tools.tsx). Refine this into typed reason codes and a setup summary of supported/unavailable operations rather than building a second importer. Executor's [structured skipped-operation contract](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/packages/apps/src/contracts/openapi-compile.ts#L37-L115) is a useful reference.

Keep metadata-only [ADR 0006](../adr/0006-client-controlled-interactive-confirmations.md). A bundled collector, extra process and full tracing UI are unnecessary for an initial improvement. Define diagnostic retention/access explicitly and test arguments, results, provider error text and credentials against every new destination.

## 4. Refactor adapter orchestration, preserving central authority

**Executor evidence.** Its [dynamic router interface](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/packages/apps/src/contracts/router.ts#L48-L65) separates listing, compact summaries, description and operation resolution. This is the transferable seam; the surrounding executable app system is not required.

**Patchbay today.** [Discovery](../../packages/services/src/connection-discovery.ts) selects Slack versus remote MCP, while OpenAPI is selected separately in [consumer tools](../../packages/services/src/consumer-tools.ts) and [Connection management](../../packages/services/src/connections.ts). Invocation has another OpenAPI/Slack/MCP branch. Credential acquisition, observation preparation and failure handling are repeated across probe, consumer refresh and update preparation.

**Proposed refactor.** Introduce a small application-code adapter registry with typed preparation/discovery/invocation operations and explicit capabilities. Keep it within the services package. Share the preparation orchestration where callers have the same requirements; preserve distinct Owner and consumer authority checks.

The shared service must still own live authorization, policy, fingerprints, credential snapshots, capacity, Activity and the final outbound coordinator. Each invocation receives that guarded handoff; an adapter must not bypass it. Do not introduce downloaded executable plugins or generic app deployment. This extraction is worthwhile before adding further adapter kinds, not before every ordinary Provider Definition.

**Verification seam.** Reuse public MCP/OpenAPI/Slack journeys plus held-handoff revocation tests. The result is successful only if adapter selection and orchestration change without weakening denied-call, stale-definition, cancellation, restore or credential-generation behavior.

## 5. Measure and then reuse preparation work

**Executor evidence.** [OpenAPI preparation](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/packages/apps/src/implementation/openapi-source.ts#L219-L275) versions its stored format and bounds an immutable account-free cache by entries and bytes. [Operation resolution](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/packages/apps/src/implementation/openapi-source.ts#L983-L1006) reuses prepared schemas by revision while recreating the account-bound handler.

**Patchbay today.** [Consumer refresh](../../packages/services/src/consumer-tools.ts) recompiles an applied OpenAPI document; [validation](../../packages/services/src/tool-preparation.ts) starts a new terminable worker for each job, including arguments and results. These choices contain untrusted schema work. Their actual cost has not been measured here.

**Proposed investigation.** Measure cold/warm search, describe and call with realistic Connection/tool counts, concurrent consumers and a slow source. Separate network, worker startup, compilation and validation time. Executor's [controlled discovery benchmark](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/e2e/benchmarks/discovery.ts#L99-L119) provides a useful evidence pattern, not a Patchbay performance baseline.

If justified, reuse validated immutable OpenAPI artifacts by document digest, target/setup revision and preparation-profile version. A compiled-validator cache would stay inside bounded terminable workers, with byte/entry limits and invalidation on worker termination or profile changes. Keep credentials and permission decisions out of caches. Preserve the one-second job limit, parent cancellation and two-worker ceiling.

Do not serve a cached MCP definition instead of the complete immediate pre-dispatch refresh required by [D5](upstream-profiles-contract.md). Metadata reuse must never become a permission lease or revive invalidated approval. A worker pool is a larger lifecycle change than caching plain preparation artifacts and should be justified separately.

## Keep the current boundaries

Patchbay already has valuable behavior to preserve: fingerprint-bound Owner review, independently revocable group-bound Client Authorizations, final outbound permission checks, no invocation replay, response-size/work limits, encrypted installation state and metadata-only history. Relevant authorities are [ADR 0015](../adr/0015-tool-discovery-and-live-dispatch-policy.md), [D4](tool-policy-contract.md), [ADR 0016](../adr/0016-bounded-upstream-profiles-and-connection-credentials.md) and [D5](upstream-profiles-contract.md).

- **Code execution and app hosting:** Executor's [MCP docs](https://executor.sh/docs/mcp) explain the benefit of joining/filtering data before it reaches the model, but also document cooperative interpreter limits, result-size risks and unavailable program continuation after restart. This research does not establish a need to reverse Patchbay's deferred code-execution decision.
- **Batches:** V2 [direct calls](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/packages/mcp/src/implementation/execute.ts#L1862-L1986) show the simpler intermediate feature: ordered independent outcomes. If repeated independent calls become a demonstrated problem, design a bounded batch over the existing service first, with separate live checks/capacity/Activity per call and no atomicity or replay promise.
- **Central approvals:** Executor's [approval model](https://executor.sh/docs/concepts/tools-and-approvals) belongs to its authored operations. Patchbay deliberately leaves interactive confirmation to clients. Upstream destructive/read-only hints must not replace Owner-established classifications.
- **Reusable accounts:** V2 accounts can serve multiple apps, but Patchbay's per-Connection credential custody and named Credential Scopes solve a different problem. Do not merge Connection credentials or introduce human consumer accounts merely to match that model.
- **Result forwarding:** V2 [removes JSON text duplicating structured content](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/packages/apps/src/implementation/mcp-call.ts#L67-L85). This can reduce context, but it changes the received envelope. Preserve Patchbay's accepted result-forwarding contract unless a separate decision changes it.
- **OAuth recovery:** Executor's [renewal outcome taxonomy](https://github.com/UsefulSoftwareCo/executor/blob/7070515299d9d647895c960ceafb5db86804a6dd/packages/sdk/src/implementation/oauth.ts#L445-L462) distinguishes grant rejection, client rejection, rate limiting and temporary failure. That helps diagnostic wording. Patchbay already has [single-flight refresh](../../packages/services/src/upstream-oauth-credentials.ts), and D5 deliberately requires reconnect after uncertain rotation. Do not copy retry behavior or clear the durable pending marker without a separately reviewed credential-lifecycle change.
- **Stack and topology:** Executor's Effect/app-runtime/database choices do not justify replacing pnpm/Turbo, shared services, SQLite/Drizzle or the single-server installation model.

## Suggested follow-up

Draft one bounded discovery contract amendment covering failure isolation, concurrency, ranked matching and cursor behavior, with the public fixture cases above. Follow with the adapter extraction and safe diagnostic improvements as separate slices. Use measured preparation costs to decide whether a cache/pool slice is warranted. Keep batch/code-mode/app-hosting proposals outside those slices.

Existing real-client, real-account and Owner acceptance gates remain necessary; another project's tests or this research cannot close them. No issues were created or changed, and no implementation or ADR was changed by this note.
