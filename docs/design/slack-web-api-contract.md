# Slack Web API user OAuth

Accepted implementation scope, 2026-11-11. After discussing the limits on community
workspaces, the Owner asked to try user OAuth. This supersedes the earlier
no-app-grant requirement in the [authorization research](slack-authorization-research.md).
It extends the user OAuth integration in [#50](https://github.com/christianalares/patchbay/issues/50),
using the existing public-installation, controlled-upstream and browser test seam.
The selected default is recorded in [ADR 0025](../adr/0025-slack-web-api-user-oauth.md).

## Setup and authority

In an Owner-managed SQLite installation, the operator registers one Slack app through Slack's website,
without a bot feature or Bot Token Scopes. The installation saves one reusable
OAuth App Registration for the `web-api` setup. The first Client ID save establishes
that default; the Slack app setup page under Connections manages it thereafter.
Link it from the Slack group and Slack authentication pages, with a return to the
originating Connection when applicable. General Settings has no Slack app card,
and no separate Apps menu or app-enablement state is introduced. New workspace Connections
reuse it without another Client ID entry. Each Connection retains its approved
app configuration snapshot and separate user grant. Changing the default affects
new bindings; existing bindings and grants remain active until explicitly
reconfigured. Removing Connections does not remove the registration. See
[ADR 0026](../adr/0026-installation-slack-app-registration.md).

The Owner opens Add connection → Slack and creates a named Connection. The first
setup collects app details inline. With a saved registration, creation continues
directly to Slack authorization using its reviewed registration revision. A
failed start preserves the new Connection and opens authentication recovery.
The Owner authorizes
the intended workspace/user in that browser, and explicitly confirms the returned
grant. The operator registers the exact displayed HTTPS callback once in the
Slack app. Patchbay exchanges and encrypts tokens on its server.
Neither a CLI on the browsing computer nor a browser on the server is required.

Use Slack's dedicated `oauth/v2_user/authorize` and `oauth.v2.user.access` flow,
the `slack-user-rfc` token-response profile, and S256 PKCE. Enable Slack's one-way
public-client PKCE setting; the exchange sends the Client ID and verifier without
a client secret. The generated manifest sets `oauth_config.pkce_enabled` and
requests token rotation. Slack documents a 30-day refresh-token lifetime for
PKCE apps; reconnect remains necessary when Slack expires or revokes access.
User-token normalization, browser/state binding, explicit confirmation, missing
scope rejection, encrypted custody, refresh fencing and disconnect behavior use
the [upstream profiles contract](upstream-profiles-contract.md).

An app grant remains required in each workspace. A regular member can authorize
where workspace policy permits; app restrictions or required administrator
approval can prevent this. An operator can register the app in a workspace they
control and activate unlisted distribution for testing/pilots in other workspaces,
subject to Slack's distribution rules. This regular Web API route does not inherit
Slack hosted MCP's internal/Marketplace-only eligibility. Workspace approval and
Slack's distribution rules apply to both registration models.

The reusable registration is limited to the bundled Slack Web API public-client
setup. Local forks, hosted MCP, custom endpoints and other providers cannot inherit
it. New authorization checks the displayed registration revision before preparing
its binding. Owner authority, revision checks and the backup fence protect app
changes. The public Client ID is durable installation data and survives backup;
user tokens remain encrypted per Connection.

## Deployment-configured Slack app

[ADR 0037](../adr/0037-use-a-shared-slack-app-for-hosted-connections.md) extends
the Slack Web API setup to hosted PostgreSQL. With `PATCHBAY_SLACK_CLIENT_ID`
configured, any User who can manage Connections in a Workspace can sign in to
Slack without entering app credentials. The dashboard uses
`<dashboard-origin>/api/upstream/oauth/callback/slack` for new authorizations.
Configure the exact HTTPS URL in the Slack app and enable PKCE. Use the same
Client ID on processes serving the same installation. See the
[Railway setup steps](../../.railway/README.md#prepare-authentication).
Provide the destination's `PATCHBAY_SLACK_CLIENT_ID` to `backup restore` as well
as to the restored server so the recovery report shows the callback that fresh
authorization will use.

The callback recovers the originating Connection from a short-lived OAuth
attempt and verifies its browser, session, Workspace authority, and exact
callback before exchanging a code. Approval and encrypted token storage apply
to that Connection. Reauthorization on the same origin reuses the saved Slack
app and callback. After disconnecting, the next authorization uses the current
deployment configuration. An installation without the environment setting can
still enter a Slack app's Client ID and register the displayed Workspace callback.

## Read projection

The `web-api` setup pins `https://slack.com/api` and six GET methods:

- `auth.test`: explicitly verify the connected user/workspace.
- `conversations.list`: list accessible conversations, including DMs when requested.
- `conversations.history`: read a channel or DM page.
- `conversations.replies`: read a thread page.
- `search.messages`: search as the connected user.
- `users.info`: read basic user information.

The exact user scopes are `channels:read`, `groups:read`, `im:read`, `mpim:read`,
`channels:history`, `groups:history`, `im:history`, `mpim:history`, `search:read`
and `users:read`. No write method, bot scope, channel join, mark-read operation,
automatic pagination, retry or upstream executable definition is introduced.
Paging and searches are explicit bounded arguments. Slack may impose stricter
rate limits or method restrictions for the app's distribution class.

Slack's HTTP-200 `ok:false` JSON envelopes remain explicit results; tools explain
that callers must inspect `ok` and `error`. Transport failures remain sanitized
errors and are not retried. This slice does not add automatic reauthentication
classification for every Slack error envelope. Labels are Owner notes, not
verified identity claims; identity checks are explicit API calls after consent.

Access follows the authorizing user's Slack permissions and scopes, including
eligible private conversations and DMs; a grant is not limited to one channel.
Access Groups select tools, not channels or search terms. Read-only classification
still requires Owner review under the [tool policy contract](tool-policy-contract.md).
Separate Connections keep separate local credentials but do not promise that
Slack independently revokes grants for the same app/user. Disconnect removes
local access without uninstalling the Slack app.

## Compatibility and acceptance

The bundled Slack definition advances to revision 3, retaining `hosted-mcp` as an
explicit alternative. The selected [browser-session setup](slack-browser-session-contract.md)
remains available under Other Slack setup methods. Existing Connections retain
their pinned definitions and credentials; the new default does not migrate them.

The initial revision-2 trial exposed a real response-format mismatch: Slack's
user-only endpoint returned `ok: true` and top-level `token_type: Bearer`, with
comma-separated scopes and no `authed_user`. Revision 3 explicitly selects the
RFC user-only profile and its runtime capability. The legacy profile's stricter
token-shape rule is preserved. The redacted diagnosis records types and field
presence only; token values and identity fields are not diagnostic output.

Verify catalog creation and browser setup, public-client exchange without a secret,
separate workspace grants, restart/refresh, consumer DM/search reads, live policy
removal, rejected bot-only/failed/missing-scope/denied reconnects, explicit API error
envelopes, and one request on transport/rate-limit failures through public seams.
Retain private-client OAuth form regression coverage for hosted MCP and Google.

Synthetic provider fixtures do not establish real Slack consent, actual community
workspace eligibility or endpoint reachability. A real attempt must separately
confirm app manifest acceptance, browser callback, explicit grant confirmation,
identity, safe channel/DM reads and another workspace where policy permits.

## Official references checked 2026-11-11

- [User OAuth](https://docs.slack.dev/authentication/installing-with-oauth/)
- [User token exchange](https://docs.slack.dev/reference/methods/oauth.v2.user.access/)
- [PKCE and refresh lifetime](https://docs.slack.dev/authentication/using-pkce/)
- [App distribution](https://docs.slack.dev/app-management/distribution/)
- [Member app approval](https://slack.com/help/articles/202035138-Add-apps-to-your-Slack-workspace)
- [Conversation history access](https://docs.slack.dev/reference/methods/conversations.history/)
- [Search messages](https://docs.slack.dev/reference/methods/search.messages/)
