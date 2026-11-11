# Shadcn dashboard delivery

Owner-requested implementation of the approved screenshot draft under
[#40](https://github.com/christianalares/patchbay/issues/40).
Baseline: `997a602c64b40b95c5ac5ba3a596dcac55baf9ef`.
The implementation remains uncommitted. Pre-existing consumer OAuth runtime,
test and contract changes are preserved, not attributed to this dashboard slice.

## Components and appearance

The protected dashboard now uses the compact sidebar, neutral surfaces and
table-based layout from the approved draft, with Light, Dark and System themes.
The existing saved preference, first-paint initialization and live system-theme
updates remain in place. Mobile navigation uses the generated Sidebar sheet.

The official CLI was updated to shadcn **4.23.0**. Base UI **1.9.0** was already
installed and remains the latest published version checked for this session.
The project retains its `base-mira` registry style. Generated components use
Base UI rather than older Radix implementations.

Commands in `apps/server`:

```sh
pnpm add -D -E shadcn@4.23.0
pnpm exec shadcn add sidebar avatar breadcrumb alert empty collapsible input-group kbd progress table tabs tooltip skeleton scroll-area --yes --overwrite
pnpm exec shadcn add badge card checkbox dialog alert-dialog radio-group field label select --yes --overwrite
```

Sidebar, Avatar, Breadcrumb, Table, Tabs, Card, Badge, Alert, Empty, Skeleton,
Collapsible, Input Group, Kbd, Progress and Scroll Area now compose the production
pages. Existing forms, confirmation overlays and theme selection retain their
generated primitives. The CLI also refreshes shared dependencies such as Button.
Small generated-code adaptations preserve repository lint and accessibility
rules without blanket exclusions. Application icons use the typed Icon registry.

Official integration references:
[shadcn CLI](https://ui.shadcn.com/docs/cli),
[Base UI Sidebar](https://ui.shadcn.com/docs/components/base/sidebar), and
[Base UI releases](https://base-ui.com/react/overview/releases).

## Production behavior

- Activity uses real registered queries, compact expandable rows, optional
  history filters and a search over the loaded page. Counts and nearest-rank p95
  explicitly describe that page, not fictional 24-hour totals. CSV exports only
  its visible metadata, escapes quotes, and neutralizes spreadsheet formulas.
  Arguments, responses and credentials are not exported.
- Access Groups lead with shared Connections and their actual effective tool
  policies. Tabs link to real groups; the MCP URL uses the configured consumer
  resource. Enrollment proof, access reset, live permission enforcement and
  revision checks retain the existing service and overlay boundaries.
- The Clients page lists real Client Authorizations across groups. Labels remain
  unverified; technical IDs expand on demand. Revocation confirms the exact
  authorization, preserves failed input and leaves sibling authorizations intact.
- Connections retain provider grouping, credential labels, attention filtering
  and local logos. Loading, empty and recoverable error states use shared
  generated primitives. Failed drafts and cached content remain available.
- Activity filters and connection-grant panels keep their forms mounted when
  collapsed, preserving both input and pinned revisions.

The development-only `/prototype/dashboard` retains its fictional examples for
visual comparison. It is not a production route or a source of production data.
No schema, permission implementation or deployment topology changed.

## Verification

- `pnpm typecheck`: **9/9 tasks passed**, including production builds.
- `pnpm lint`: **5/5 tasks passed**, with existing unrelated warning/info.
  `git diff --check` passed.
- Final targeted browser checks: **20 passed in 1.4m**, covering themes, mobile
  navigation, connections, groups, client revocation, CSV privacy/formula safety,
  restricted grants and retained drafts/revisions.
- Two added collapse/reopen checks first reproduced lost filter input and a lost
  restricted grant selection. Both pass after using Base UI's installed
  `keepMounted` API. Neither retrying nor reopening grants newer authority.
- The first complete `pnpm test` run finished with **526 passed, 9 skipped and
  4 failed in 46.2m**. All four failures used old UI paths: mobile sign-out without
  opening navigation, or adding a Connection without opening Connect app. The
  corrected flows pass in the final targeted run; their security assertions
  remain intact. Earlier smoke failures also exposed a nested main landmark and
  an outdated request-fault assumption; both were corrected before this run.
- Final complete `pnpm test`: **529 passed, 9 skipped and 1 failed in 45.6m**.
  All four corrected UI flows pass. The unchanged consumer issuance queue test
  expected an overloaded 503 but received 96 valid 303 responses, matching the
  timing sensitivity already recorded in the
  [credential dashboard delivery](credential-dashboard-delivery.md#validation).
  It passed **3/3 unchanged serial repetitions in 16.5s**. This does not erase
  the full-run failure or establish that the queue test's timing issue is fixed;
  no authentication or queue implementation was changed for this slice.
- `pnpm test:build-cache`: **1 passed in 33.5s**. Five cold build tasks reported
  MISS, then all five reported HIT after a fresh frozen installation. The public
  Owner journey passed after both builds. This gate ran separately because the
  queue failure stopped the root test command before its build-cache step.

Local diagnostic logs are retained as `/tmp/patchbay-shadcn-*.log`; initial full
failure artifacts are in `/tmp/patchbay-shadcn-failures/`, including the final
queue failure in `final-oauth-queue/`. No application, test or dependency inputs
changed during or after the final complete run.

Inspected controlled screenshots:
[apps light](qa/dashboard-shadcn/apps-light.png),
[apps dark](qa/dashboard-shadcn/apps-dark.png),
[apps mobile](qa/dashboard-shadcn/apps-mobile.png),
[Activity](qa/dashboard-shadcn/activity.png),
[Access Group](qa/dashboard-shadcn/access-group.png), and
[Clients](qa/dashboard-shadcn/clients.png).
These show isolated test installations, not private account data.

## Installation and acceptance

Installed on the existing native service at port 7331 on 2026-10-28 after the
Owner explicitly approved installation. The canonical origin remains
`https://krilles-privat.tailce50d4.ts.net:7331`; Activity is `/activity`, not the
development-only prototype URL. The separate draft preview on port 4173 remains
available. No commit, publication or issue closure was performed.

`pnpm release` ran from an isolated source snapshot with a frozen offline install,
so assembly never overwrote the running release. Comparison with the installed
runtime caught an already-live, uncommitted consumer OAuth scope fix. The final
snapshot retains that exact fix rather than reverting it; unrelated pending
consumer test/contract edits were not included in the release source archive.
Every emitted runtime, CLI and shared-library file matches its installed
counterpart. A clean build omits only unreferenced legacy outputs left in the old
incremental build; the comparison verifies those modules have no remaining import
references. Runtime dependencies retain their versions.

All 103 browser files are byte-identical to the verified workspace build. The SSR
comparison differs only in source-debug paths inside TanStack's manifest and its
derived manifest filename. The extracted final archive passed **23 packaged
browser/protocol checks in 1.8m** with `PATCHBAY_TEST_CLI`, including the dashboard,
preserved drafts/revisions, exact revocation, Codex offline scope and the official
OAuth client. An earlier rejected candidate's exploratory run had 19 passes and a
five-second startup observation timeout while another archive was building; it
was not installed. Its logs and the rejected core comparison remain retained.

The native stop/start receipts confirmed readiness with the original installation
ID `848fedaf-c07d-4b09-a590-a9ec625158fa` and creation time. Installation data was
copied privately while stopped, not restored or reinitialized. Selected
configuration metadata matched before and after: 10 Connections, one additional
credential, 379 tool routes, one Access Group, 10 grants, 10 tool policies,
11 Client Authorizations and eight upstream OAuth setups. Credential generations,
revisions/statuses and Owner generation also matched. No token, app secret or
encrypted credential value was inspected. The service configuration is unchanged.

Tailnet HTTPS readiness and public installation status passed. Served Activity,
Clients, protected-shell and stylesheet assets matched the tested package's
SHA-256 values. Anonymous Clients access redirects to login, and the production
prototype still returns 404. Tailscale exposure settings were not changed.

The source archive, tested package, previous release directory, prior canonical
archive and verification receipts remain in
`release/evidence/dashboard-shadcn-2026-10-28T11-02-20-443Z/`.
The stopped data snapshot is private under
`~/.patchbay-upgrade-snapshots/dashboard-shadcn-2026-10-28T11-02-20-443Z/`.
The canonical release archive now matches the installed package.

Archive SHA-256:
`6f9af64661e70b0e7dc71836cfdc3d6f29f2406302d95208e62e01d41123cf2f`.

The approved draft establishes the visual direction, not full release acceptance.
Broader #40 owner journeys and real-provider/client checks remain separate from
these controlled browser results.
