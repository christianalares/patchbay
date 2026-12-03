# Slack Web API user OAuth delivery — #50 extension

The [accepted contract](slack-web-api-contract.md) and
[ADR 0025](../adr/0025-slack-web-api-user-oauth.md) make regular Slack Web API
user OAuth the default Slack setup. Each workspace/user gets a separate
Connection. Sign-in happens in the dashboard browser and returns to the server;
no bot, consumer CLI or server browser is needed. A Slack app grant is required,
and workspace approval policy still applies. Browser-session and hosted MCP
alternatives remain available.

The isolated review baseline is `2ab9ce8ccbdff777041e54b1b209a0842f08814c`.
Final application, test, dependency and release inputs are commit
`f8461805e0c9b8ba245ee21665c24ea9628caf42`; subsequent changes are documentation.
The first real callback exposed Slack's RFC Bearer response shape. A separate
opt-in response profile and provider revision 3 handle it without changing the
legacy profile. Both [independent reviews](reviews/slack-web-api-review.md) have
zero unresolved findings.

## Verification

| Check | Result |
| --- | --- |
| `pnpm typecheck`, `pnpm lint`, `pnpm build` | Pass: nine type tasks, five lint tasks and five build tasks. Existing informational lint diagnostics remain. |
| OAuth behavior regression before the RFC correction | 48/48 Slack Web API, Gmail and Calendar cases pass. |
| RFC correction | A failing public callback test reproduced the real mismatch. Seventeen of eighteen focused Slack cases then passed; the remaining five-second readiness timeout passed on an unchanged-budget rerun. All four timing failures selected from earlier runs passed together. |
| Extracted corrected release | Sixteen of eighteen Slack Web API, hosted and browser-session cases pass. The two initial server-start observation timeouts both pass on the unchanged-budget rerun: all eighteen cases verified. |
| Real Slack | Consent, callback and explicit confirmation succeed. Identity matches Snouts with no bot identity. Channel list/history and DM list/history return successful Slack results. A further identity read passes after native service restart. No message content is retained in evidence. |
| Broad run at `01b4309` | Intentionally stopped after the Owner questioned its cost: 299 pass, one five-second catalog server-readiness timeout, two interrupted, three skipped, 273 not run (30.9m). This is not a passing full-suite result. The attempted environment override was filtered by Turbo; the observed budget remained five seconds. No further broad run is required for this slice. |

Local non-secret logs use `/tmp/patchbay-slack-*`. Private receipts, the retained
failure contexts, source comparison and setup evidence are outside the checkout.
The workflow now defaults to focused verification and requires a concrete reason
for a long full-suite run.

## Installed result

The tested darwin-arm64 archive is
`release/patchbay-0.1.0-slack-user-oauth-f846180-darwin-arm64.tar.gz`, SHA256
`1687fb0ab562aa1d1ffe06174a6a500ee83503044d2abd2af838fe8993381297`.
All 1,241 deployed symlinks resolve within the extracted release. The tested
runtime is installed at the stable release path. A private stopped-state backup
and the previous runtime are retained. Installation identity, key, stored
credentials, existing policies and service configuration matched across upgrade.
Temporary redacted token diagnostics are absent from the installed runtime.

The real `slack.snouts` Connection has one saved user grant and six discovered
read tools. The Owner explicitly approved those six current definitions for the
Admin Access Group in Selected tools mode. Existing `slack.fantasyguiden` remains
available. The server is ready after restart.

The new app's unlisted distribution is enabled. Reuse its Client ID for another
Connection and choose the intended workspace on Slack's consent page. Actual
authorization in another workspace where the Owner is only a regular member,
provider refresh after real expiry, and a new real consumer-client acceptance
remain separate checks; fixtures and the operator read probe do not establish
those outcomes. No acceptance issue was closed by this delivery.

The subsequent [installation app registration delivery](slack-app-registration-delivery.md)
replaces repeated Client ID entry with a saved installation default.

## Hosted PostgreSQL follow-up

The Owner requested self-serve Slack Connections across all Patchbay Workspaces.
[ADR 0037](../adr/0037-use-a-shared-slack-app-for-hosted-connections.md) extends
the Slack setup from [#50](https://github.com/christianalares/patchbay/issues/50).
The implementation starts at `32406ee` and the verified application source is
`e59d316`. The hosted Slack app uses one callback and retains per-Connection grants.

- The initial fixture reproduced the disabled sign-in button. A shorter red run
  confirmed it before the OAuth exchange. The first override check received a
  generic 503, and the final scenario verifies rejection with a 400.
- `pnpm quality` passed. With `PATCHBAY_TEST_POSTGRES_BIN` pointing to PostgreSQL
  18, `pnpm test:focused postgres-mcp.spec.ts postgres-restore.spec.ts slack-web-api.spec.ts`
  passed the three selected scenarios for hosted authorization, callback recovery,
  and existing Slack Web API authorization. The hosted scenario covered Personal
  and Shared Workspaces, a wrong callback, and a caller-supplied Client ID override.
- The shared HTTPS callback is registered in the Hidden Village Slack app.
  Production release, environment configuration, and real Slack consent remain pending.
