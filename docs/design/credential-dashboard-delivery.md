# Connection and credential dashboard

Bounded Owner-requested dashboard work under [#40](https://github.com/christianalares/patchbay/issues/40)
and compatible catalog additions under [#26](https://github.com/christianalares/patchbay/issues/26).
Baseline: `0070abef34f5c1c1b4594de101b14e10f80b82f3`.
Reviewed checkpoint: `57758e4a5fc4df795be551187f6b2779b898ef73`.
Installed application and full-suite source: `a701b8e513dd13afb15db5bc4ec3566b1554c93d`.
Test-harness follow-up: `c44bb8df0d82b3d3e2cac685f0179f6669321c08`.
That follow-up changes tests only; application, dependency and release inputs
remain identical to the tested and installed `a701b8e` package.

## Delivered behavior

- Connections are grouped by provider with search, saved-credential labels,
  attention filtering and locally served logos. Available apps distinguish
  official hosted MCP from existing API projections; custom MCP setup remains
  separate. Logos use SVGL with retained attribution, except Trigger.dev's
  official brand asset. Existing Light/Dark/System behavior remains intact.
- Authentication shows the default token and each additional credential equally,
  with saved/rejected state, exact currently routed tools and a shared source.
  Tools are grouped by the same routing. Counts describe last observed routing,
  not the provider token's full authority. Duplicate-tool precedence and separate
  Access Group permissions are explicit.
- Adding, replacing and consolidating credentials use addressable pages with
  pinned revisions and retained failed drafts. Removal uses a short confirmation.
  Failed candidate loading has an explicit retry and cannot masquerade as an empty
  compatibility result; failed background refresh preserves the mounted draft.

The real bank's saved routing metadata was inspected without reading tokens:
the default credential handles seven read tools, including bookkeeping reads;
Bookkeeping handles three record/write tools. Labels do not establish access.
No schema, credential routing or permission-enforcement implementation changed.
Shared Google OAuth app storage remains deferred at the Owner's request to focus
on dashboard UX first.

Inspected controlled screenshots:
[apps light](qa/credential-dashboard/apps-light.png),
[apps dark](qa/credential-dashboard/apps-dark.png),
[apps mobile](qa/credential-dashboard/apps-dark-mobile.png),
[credentials light](qa/credential-dashboard/bank-credentials-light.png),
[credentials dark](qa/credential-dashboard/bank-credentials-dark.png),
[credentials mobile](qa/credential-dashboard/bank-credentials-mobile.png),
[tool routing](qa/credential-dashboard/bank-tools-dark.png), and
[connection card](qa/credential-dashboard/connections-dark.png).
These use controlled fixture data, not private bank data. Owner visual acceptance
remains separate.

## Native MCP priority

The Owner corrected the initial service list to prioritize existing native MCP.
Added release-owned data recipes using the current remote MCP/OAuth profiles;
no new REST adapters or downloaded executable code were added.

| Service | Route | Official evidence |
| --- | --- | --- |
| GitHub | Hosted MCP, fine-grained PAT | [GitHub setup](https://docs.github.com/en/copilot/how-tos/copilot-in-your-ide/customize-copilot/extend-copilot-with-tools-and-context/set-up-the-github-mcp-server) |
| Supabase | Hosted MCP, management PAT | [Supabase MCP](https://supabase.com/docs/guides/ai-tools/mcp) |
| Neon | Hosted MCP, dynamic OAuth, read scope | [Neon clients](https://neon.com/docs/ai/connect-mcp-clients-to-neon) |
| Cloudflare | Hosted MCP, dynamic OAuth | [Cloudflare servers](https://developers.cloudflare.com/agents/model-context-protocol/cloudflare/servers-for-cloudflare/) |
| Railway | Hosted MCP, dynamic OAuth | [Railway MCP](https://docs.railway.com/ai/mcp-server) |

Public OAuth discovery was checked on 2026-10-26. Railway uses the backboard
authorization-server metadata, not proxy metadata with a query-bearing endpoint.
Supabase uses its documented manual PAT route because the current automatic
registration profile does not implement its confidential-client route. Cloudflare
guidance states that an `execute` tool grant covers that whole tool; provider
consent must restrict its underlying API authority.

Notion stays on its official hosted MCP; Gmail and Calendar retain the existing
release-owned REST projections. Eight apps are available in total. Six requested
services are displayed without connect actions: Vercel requires approved clients;
Trigger.dev's documented MCP is local CLI/stdio; Slack needs additional OAuth
resource/client support; Drive's native MCP has Workspace preview prerequisites;
Outlook and X need a supported-route review. No accepted authentication binding
was weakened to make a service appear ready.

## Standards

The independent reviewer inspected the actual committed diff and repository
rules. One P2 finding: failed consolidation candidate loading fell through to
"No compatible saved Connections" and lacked retry, against the query failure
rule in [data access](../agents/data-access.md). Fixed in `a701b8e`; the reviewer
read the fix and confirmed it resolved. No actionable baseline smells or further
standards findings were reported.

## Spec

The independent reviewer inspected the diff, live #40/#26 and accepted credential
contracts against the Owner's dashboard/credential request and native-first
correction. No material omissions, scope creep or wrong implementations were
found within this bounded slice. Fixture destinations do not establish real
provider consent or interoperability. Cloudflare/Railway discovery returned 403
in the reviewer's environment, limiting independent confirmation of exact metadata
fields; the main implementation session's public discovery checks were available.

Review result: Standards 1 finding, resolved; Spec 0 findings. Real-provider and
Owner acceptance remain separate under #38/#40 and the parent specification.
The standards reviewer also inspected the final five-file test-harness follow-up
and found no further violations, smells or weakened assertions.

## Validation

- Final source: `pnpm typecheck`, 9/9 tasks; `pnpm lint`, 5/5 tasks, with existing
  unrelated warnings/info; `git diff --check` passed.
- Before review, focused native/dashboard cases: 14 passed, 1 failed because the
  new test used PUT instead of PATCH for an edit. After that fixture correction,
  the bank UI plus appearance cases passed 4/4. An earlier exploratory run had
  an invalid search limit/theme selector; a separate run was interrupted after
  detecting a sync/async formatter type error. None is claimed as a passing run.
- Review-fix browser coverage passed 2/2 in 12.8s. Its exploratory attempts first
  omitted required protocolVersion, then faulted the Owner query as well as the
  candidate query. The final fault targets the new candidate request and checks
  initial retry plus cached draft retention/recovery.
- `pnpm release` ran from a separate frozen, offline-installed source snapshot.
  The assembled archive was extracted and tested with `PATCHBAY_TEST_CLI`:
  catalog native PAT dispatch, five OAuth journeys, bank UI/recovery and appearance
  cases passed 11/11 in 1.2m. These use controlled upstreams.
- `pnpm test` on `a701b8e`: **523 passed, 9 skipped, 5 failed** in 45.2m. Four
  existing fault cases used a fixed 32-unit file-size limit and failed during
  startup's larger bundled catalog rewrite, before their intended request-time
  fault. These were reset, catalog publication, Owner recovery and refresh
  persistence. The fifth case expected an overloaded issuance queue response,
  but received 96 valid 303 responses. This full run is not claimed as green.
- The test-only follow-up measures the shell's actual file-limit unit in an
  isolated Node process, then measures startup WAL size. Its budget allows
  startup and a preliminary commit such as the refresh fence; each case still
  requires the target mutation to fail and verifies preserved authority or
  non-replay. Node 24's [report implementation](https://github.com/nodejs/node/blob/v24.21.0/src/node_report.cc#L685)
  exposes raw RLIMIT_FSIZE bytes despite the legacy `file_size_blocks` name.
  Environment and network diagnostics are excluded; only that numeric limit is
  printed. No production storage or authentication implementation changed.
- Final affected/harness checks: **7 passed in 52.3s**, including all five failed
  cases, normal installation inspection and interrupted initial disk writes.
  The unchanged queue test also passed **3/3 repeated serial runs in 18.7s**;
  its observed timing sensitivity remains documented rather than hidden by a retry.
  Intermediate calibration runs preserved in the logs include overly generous
  refresh headroom, an ineffective POSIXLY_CORRECT assumption, and colored
  `node -p` output; the final probe uses explicit numeric stdout.
- `pnpm test:build-cache`: **1 passed in 33.9s**. Five cold build tasks reported
  MISS, then all five reported HIT after a fresh frozen installation; the public
  Owner journey passed after both builds.
- Final `pnpm typecheck`: **9/9 tasks**; final `pnpm lint`: **5/5 tasks**, retaining
  the existing unrelated warning/info; `git diff --check` passed. These final
  checks include the committed test-harness follow-up `c44bb8d`.

No production inputs changed after the complete run. Targeted correction and
regression results complement that run; a second all-green complete run has not
been claimed. The nine skips retain their platform/environment prerequisites.

Local diagnostic logs are retained in `/tmp/patchbay-credential-ux/`, including
the original failures, final focused/package checks and complete suite output.
The first live-asset check expected a file named after Add connection, but its
chunk is route-named `new-*`; corrected the filename selection and both assets
matched the packaged SHA-256 values over tailnet HTTPS.

## Running installation

Upgraded the native service on port 7331 with the tested extracted package.
The prior release and archive remain recoverable under
`release/evidence/credential-dashboard-a701b8e/`; installation data stays separate.
Stop/start receipts reported ready with the same installation ID
`848fedaf-c07d-4b09-a590-a9ec625158fa` and creation time. The public installation
status endpoint returned ready over tailnet HTTPS. Served app-selection and
credential-editor assets matched the tested package.

Read-only metadata comparison before/after restart was identical for seven
Connections, one additional scope, tool routes, credential generation/status and
five OAuth setups. The seeded catalog now contains the eight intended providers.
No stored token, app secret or encrypted credential value was read for this check.
Tailscale Serve still maps HTTPS 7331 to `127.0.0.1:7331`; other routes are unchanged.

Archive SHA-256:
`4390dc1c83ca655ceaba98323512fceb0379ce9e054f681c2a160b6e4c2638d9`.

The new recipes are not claimed as verified with intended real accounts. Existing
Google grants and consumer authorization were preserved; no new provider consent
was performed. The broader #40, #38 and #1 acceptance remains open.
