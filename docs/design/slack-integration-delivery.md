# Slack hosted MCP — #50

The Owner requested an Executor-like Slack integration and delegated the access
model decision with “Keep it simple.” The selected scope is Slack user OAuth
with the existing Access Group tool policies. Channel access follows Slack's
permissions; this slice does not introduce channel restrictions.

Issue: [#50](https://github.com/christianalares/patchbay/issues/50).
Starting commit: `997a602c64b40b95c5ac5ba3a596dcac55baf9ef`.
Implementation and review used `codex/slack-integration`. The reviewed changes
were then applied to the original checkout, preserving its existing dashboard,
Vercel, Trigger and tool-policy edits and its empty staging area.

## Implementation

The bundled definition uses Slack's official `https://mcp.slack.com/mcp`
endpoint, legacy MCP 2025-03-26, and preregistered operator-owned app credentials.
Setup shows its exact callback, user scopes, internal/Marketplace eligibility,
user identity implications and refresh prerequisites. The shared OAuth app form
also preserves Google's existing setup behavior. The callback is visible before
credentials are saved.

The [upstream profiles contract](upstream-profiles-contract.md) now specifies
the independently pinned same-origin resource URI and explicit Slack user-token
normalization on code exchange and refresh. Metadata must match the declared
resource and issuer. Bot-only, failed and malformed grants are rejected.
Existing encrypted storage, explicit Owner confirmation, refresh fences and
live consumer policy remain authoritative. Two capability flags prevent older
runtimes from treating the new recipe as supported. No database migration,
provider credential substitution or automatic tool retry is introduced.

Official [MCP documentation](https://docs.slack.dev/ai/slack-mcp-server/),
[resource metadata](https://mcp.slack.com/.well-known/oauth-protected-resource),
[issuer metadata](https://mcp.slack.com/.well-known/oauth-authorization-server),
[user-token exchange](https://docs.slack.dev/reference/methods/oauth.v2.user.access/)
and installed MCP SDK 2.3.1 APIs were inspected on 2026-11-06.

## Verification

Six public-installation journeys cover catalog availability and browser setup,
the forked bundled recipe through app setup and explicit browser confirmation,
resource URI binding/rejections, both top-level and nested user-grant shapes,
restart/rotation, separate account credentials, actual consumer invocation and
live permission removal, and failed reconnects preserving working credentials.
Provider/network fixtures are controlled HTTP services; no service mocks or
database assertions establish these results.

The resource and token-profile tests failed before their corresponding support
was implemented. Initial dashboard test attempts used hidden advanced fields,
missed the existing creation review step, and expected the automatic-sign-in
button's label on a preregistered setup. Those selectors were corrected against
the rendered public flow. The journey also found and fixed the missing visible
callback on an unconfigured app.

Desktop and mobile setup were visually inspected with blank credential fields:
[isolated desktop](qa/slack/desktop.png), [isolated mobile](qa/slack/mobile.png),
[integrated desktop](qa/slack/integrated-desktop.png),
[integrated mobile](qa/slack/integrated-mobile.png).

Verification completed on 2026-11-07:

| Check | Result and source |
| --- | --- |
| `pnpm build`, `pnpm typecheck`, `pnpm lint` | Pass for the isolated implementation and corrected tests; typecheck/lint also pass in the integrated original checkout. |
| `pnpm --filter @patchbay/cli test slack.spec.ts --workers=1` | 6/6 pass in isolation; all six also pass in the full two-worker suite and the integrated original checkout. |
| Initial whole run at `d4b0ab0` | Stopped after the existing catalog helper's four exact-list assertions rejected the new Slack entry: 129 passed, four failed, two interrupted, 408 not run. The started cache check was cancelled. No passing whole run is claimed. |
| Catalog expectation correction `3b2db79` | Adds Slack to the existing explicit bundled identities; the three initially failing public cases pass separately (26.8s), and every catalog case passes in the final whole run. |
| Final `pnpm test` at `3b2db79` | 532 passed, nine expected external/platform skips, two test-harness failures (48.4m). All Slack and upstream OAuth cases pass. The two failures and their corrections are preserved below. |
| Corrected installation/recovery cases at `933b0ca` | 2/2 pass together with two workers (31.8s). Individual command/readiness bounds and credential-preservation assertions are unchanged. |
| `pnpm test:build-cache` at `933b0ca` | 1/1 passes (36.3s): five cold-build MISS tasks and five fresh-install HIT tasks, with a public Owner journey after each. Run separately because the failed whole command did not reach this gate. |

The first final-run failure was the nine-cold-start installation test hitting
its aggregate 30-second Playwright limit; its cause explicitly reported that
timeout. The corrected case takes 31.4 seconds with a 90-second aggregate
budget and unchanged five-second individual readiness checks. The second was a
recovery disk-write fixture allowing two startup-sized spans, so catalog growth
masked its intended transaction failure. One startup span restores the real
fault; the 28.9-second passing case verifies the prior credentials/session
survive and a subsequent deliberate recovery succeeds. These matching test-only
corrections already existed in the original checkout and were copied narrowly
into the isolated review branch. The passing OAuth rotation fault test needed
no change.

Application source is unchanged from the final whole run through the subsequent
test-only corrections. The whole result remains **532 pass / 9 skip / 2 fail**;
the two corrected passing cases are separate evidence, not a claimed new whole
run. The integrated checkout retains its unrelated implementation changes and
receives type/lint plus all six public Slack journeys; it is not described as
the exact source of the isolated whole run.

Both independent [review axes](reviews/slack-integration-review.md) report no
findings for the implementation and each test correction. Documentation links,
content and whitespace were checked after the final record update. The initial
delivery did not include deployment or real Slack consent. The later local
installation update is recorded below; no PR is claimed.

## External prerequisites

No real Slack account was connected. Actual internal-app/workspace approval,
app credentials, Slack consent, granted scopes/refresh behavior and intended
real tools remain unverified. Fixture success does not establish those facts.
No Slack app publication or real-account authorization was performed.

## Local installation update, 2026-11-07

At the Owner's request, the integrated checkout was packaged and installed into
the existing macOS background service. Build, typecheck and lint passed, and all
six Slack journeys passed against the packaged CLI/server (1.1m). The old and
new packages have identical migrations.

The service was stopped through its supported CLI before making a private,
complete installation backup and replacing its release directory. The previous
release was retained. An initial verification-script query incorrectly assumed
the Owner table had an `id` column; the failed attempt automatically restarted
the previous service. After correcting and preflighting that read-only query,
the update succeeded.

The retained installation now has a compatible bundled Slack definition. Its
installation identity, creation time, key, Owner, Connections, Access Groups,
Client Authorizations and Management Credentials were preserved. The native
service reports running/ready, and the configured HTTPS dashboard address returns
the same ready installation identity. Real Slack consent remains outstanding.


## Later default sign-in route

On 2026-11-07, the Owner requested SlackCLI browser sign-in without developer app
registration. The [browser-session delivery](slack-browser-session-delivery.md)
records that later default; the official OAuth route and its evidence above
remain available as an alternate setup.
