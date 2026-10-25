# Memories Connection verification — #44

The retained `memories` Connection now discovers all eleven supported tools and
its saved write credential successfully reads the actual archive through
Patchbay. The endpoint already included `/mcp`; the supported Owner dashboard
edit changed its protocol from `2026-07-28` to `2025-11-25` without asking for the
secret again. No Patchbay or Memories production code changed.

Baseline: `b5017006c19990b850a509b4133b12500986cca4`, after the verified and
integrated [credential-scope delivery](mcp-credential-scopes-delivery.md).
Originating requirement and accepted test boundaries are in
[issue #44](https://github.com/christianalares/patchbay/issues/44).

## Retained configuration and actual provider evidence

- One Connection uses the existing endpoint
  `https://memories-production-6bae.up.railway.app/mcp`, public HTTPS, Bearer
  authentication and protocol `2025-11-25`. No additional read Connection or
  credential scope is needed.
- A private equality check confirmed the exact authenticated saved credential
  matches `MEMORIES_WRITE_TOKEN`, and matches neither the read nor admin token.
  Eleven discovered tools alone would not distinguish write from admin.
- The supported protocol edit re-encrypted the same saved secret against its
  new binding. The credential remains ready. Read-only before/after audits
  confirmed unchanged endpoint, other Connection/tool rows, all Access Group
  grants and Selected approvals, Client Authorizations and enrollment state.
  The existing intended group's All grant remains unchanged; no other group
  received a new grant.
- Authenticated retained-dashboard refresh reports **11 supported tools**, all
  available. Browser screenshot capture timed out; the visible accessibility
  state and independent metadata audit establish this result.
- A separate fresh installation, configured through normal management and
  normal OAuth consumer enrollment, received only three Selected reads. The
  exact saved secret was decrypted with its genuine installation binding and
  reused privately in process. No Owner session, client authorization, token,
  encryption key or genuine memory payload was copied into published evidence.
- That consumer successfully ran actual `memories_list`, `memories_get` and
  `memories_search`. Only booleans/counts/codes are asserted or recorded for
  genuine data. `memories_create` was denied before dispatch, and removal of
  the Selected get permission immediately denied the same consumer's read.
  **No genuine knowledge mutation was attempted.**

This proves actual provider access through a normally enrolled disposable
Patchbay consumer, separately from the retained configuration/discovery proof.
It does not establish interoperability of an existing Raycast or other retained
client. Broader client and Owner acceptance remain separate issues.

## Isolated behavior

The opt-in fixture runs the actual built Memories modules from source commit
`255e5c4df85eb9c0fbb1631bb73d61be5b099806` (SDK `1.29.0`) against a newly created
randomly named database in a fresh loopback PostgreSQL `18.6` cluster with
pgvector `0.8.7`. It does not load the production environment. Storage is an
in-memory object adapter and embedding is deterministic; these checks do not
claim real S3 or model quality. Shutdown and startup failure cleanup close the
server and remove only the fixture-owned database.

Both isolated scenarios use public management, normal consumer OAuth and
`patchbay.call` with the real HTTP/MCP, SQL store, encryption and schema code:

- Create with retry idempotence, update into sensitive tier, matching sensitive
  recall, exclusion from an unrelated query, complete get, delete, read-token
  discovery restricted to four reads, forged mutation denial, invalid-token
  rejection, and immediate consumer-policy denial without a side effect.
- Signed PDF upload/completion/read, encrypted cue create/update/list with
  dispatch still disabled, attachment deletion invalidating its media link,
  and final memory deletion with a freshly read revision.

The sibling's existing `pnpm build` and `PGTEST_URL=<fresh-cluster> pnpm check`
also pass **6/6 tests, no skips**, types and Biome. That suite independently
checks AES-GCM compatibility/tampering, sensitive plaintext/vector removal,
embedding races, media binding, cue persistence and preloaded model behavior.
The sibling checkout remains unchanged.

## Checks and reproducibility

The final extracted-package run passes **3/3 cases**: the two
isolated scenarios and the real-provider read/policy case. It uses the durable
verified release from source `55654320d6bb3934bb244c982cb6d0a9ee149d1e` retained
by #43, rather than assuming a workspace build proves the running package.
Typechecking passes **9/9** tasks and lint **5/5**. Without explicit opt-in
variables, all three cases skip with their prerequisite explanations.

Run the affected tests with `pnpm --filter @patchbay/cli test memories.spec.ts
--workers=1`. For the isolated cases, set `PATCHBAY_MEMORIES_SOURCE` to the built
Memories checkout and `PATCHBAY_MEMORIES_TEST_PG` to a **fresh disposable**
loopback `postgres` database owned by `fixture`, with no password/query options.
The child creates its own database; it never truncates existing tables. For
the real read-only case, additionally set `PATCHBAY_REAL_MEMORIES_DATA_DIR` to
the authorized retained installation and `PATCHBAY_REAL_MEMORIES_ENV` to its
private role-verification JSON. Never put credential values in shell arguments
or test reports. `PATCHBAY_TEST_CLI` selects a verified extracted CLI when needed.

Production, dependencies, build and release inputs are identical to #43's final
tested source. Its final whole gate remains **514 passed, 0 failed, 4 expected
skips**, plus the **1/1** actual build-cache regression and **14/14** selected
extracted-package checks. Per the [delivery workflow](../agents/workflow.md),
this configuration correction with test/documentation additions reuses that
exact production evidence and runs its new affected cases; it does not claim a
new full-suite run on the expanded test inventory.

Preserved initial failures were fixture mistakes: requiring policy-only
observation metadata in a Connection summary (two cases); exceeding Memories'
real 120-request/minute bound with one long scenario (split into independent
fresh service instances); and deleting after attachment removal with a stale
revision (fixed by a public fresh read). No rate limit, revision precondition,
security assertion or production behavior was weakened. Private local logs
retain the complete failed runs.

The reviewed test source is `88d917caf3862b55cb44900aea7879128d7fe46b`;
subsequent changes record evidence and reviews only. An intentional malformed
private-config canary probe fails with a generic error and omits both the canary
and native JSON error content from output.

Independent [Standards](reviews/memories-connection-standards.md) and
[Spec](reviews/memories-connection-spec.md) reviews finish **CLEAR** against the
fixed baseline. Standards initially found one error-handling convention breach;
the shared `tryCatch` correction and its confirmation remain in the report.
Final findings: Standards **0**, Spec **0**.
