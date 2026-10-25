# Dashboard simplification after Owner feedback

Scope: the Owner's 2026-10-25 request to simplify Connections, Access Groups,
Activity, and the setup email label. This follows the usability review in
[H5 / #40](https://github.com/christianalares/patchbay/issues/40); it does not close
the remaining Owner, provider, client, or native lifecycle acceptance gates.

Starting commit: `6b1e170d1848dd1832c8ee46bfc56f16184beeca`.
Working branch: `codex/dashboard-simplification`.

The requested behavior is implemented in the [dashboard rules](../agents/dashboard.md):

- Add connection offers the bundled Notion, Gmail, and Calendar apps and a custom
  MCP form. App setup uses the existing validated catalog services. Source/import
  administration is removed from the browser; catalog CLI/API support remains.
- Groups expose connections, permissions, their MCP URL, enrollment password,
  and connected clients. Activity becomes a compact log with optional filters.
- Setup, login, and account settings label the existing Owner identifier as Email.
  Google setup has client ID/secret fields, and saved static connections have a
  direct Update token action. Existing credentials and permission contracts remain
  in force, including explicit internal-network and plaintext-credential consent.

The MCP form uses the existing supported authentication profiles: no authentication,
one protected HTTP authentication header, bearer token, or upstream OAuth. It does
not expand the upstream transport contract to arbitrary sets of headers.

## Verification

Final application/test source: `1e7fb8357325086767603d0439c776f46d21425c`.

- `pnpm typecheck`, `pnpm lint`, and `pnpm build` pass. Lint retains existing
  informational/warning diagnostics outside this change.
- The final targeted Playwright run passes **14/14** in 57.4 seconds. It covers
  Connections, custom header dispatch/token replacement, Notion/Gmail/Calendar,
  no-auth setup, Access Groups, Activity, provider updates, Settings credentials,
  reconnect consent, failed-input retention, and protected browser operations.
- `pnpm test:build-cache` passes its cold-build and fresh frozen-install/cached-build
  public Owner journeys (1 test, 32.9 seconds).
- The completed `pnpm test` run on `06541759bcea1509f5afdc59a1ed6043ccd55bbe`
  recorded **497 passed, 3 skipped, 3 failed** in 36.7 minutes. Its failures were
  old browser expectations: provider updates moved into expandable app settings;
  positional password selectors targeted the wrong form after Settings reordered;
  and the reconnect dialog heading changed. The final 14-case run includes all
  three corrected cases. Conditional skips cover Docker Compose, a retained T22
  upgrade artifact, and unsupported-platform native behavior on macOS.
- After that full run, the final application changes clarify **Refresh tools**
  (OpenAPI discovery does not validate the saved token) and retain the original
  advanced per-operation security action inside the collapsed tool inventory.
  Mutation and transport behavior is unchanged. The final type/lint/build,
  relevant browser workflows, and build-cache check cover these narrow changes;
  a second 503-case run was not performed.
- Desktop/mobile screenshots were inspected; no real provider credentials or
  saved Owner installation data were changed. Account/client/native lifecycle
  acceptance remains separate from fixtures and this usability follow-up.

## Review and preserved failures

Independent review used explicitly supplied source packets because collaboration
review agents lacked filesystem tools; a read-only CLI attempt also failed before
review because its configured model was unavailable. Standards found multiline
callback bodies and missing visible-select error associations; Spec found no-auth
setup copy incorrectly requesting a token. All packet findings were corrected and
confirmed against the supplied replacements. These are packet review results,
not independent whole-checkout review coverage. The final presentation/test diff
was also inspected locally.

The first focused pass exposed duplicate fixture app names, an asynchronous modal
assertion, and collapsed-tool expectations. Their selector/wait corrections are
retained. An earlier full run was interrupted for review corrections after
88 passes, one backup staging-cleanup assertion failure, two interrupted cases,
and 412 cases not run. The backup assertion observed a temporary `.backup-*`
stage immediately after a completed download; backup production code was unchanged,
and the same case passes in the completed full run. Neither failed/incomplete
run is represented as an all-green root suite.
