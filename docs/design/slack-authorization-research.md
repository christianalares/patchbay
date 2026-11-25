# Slack authorization research

Update, 2026-11-11: after clarifying member and administrator approval limits,
the Owner accepted trying user OAuth. The [Slack Web API contract](slack-web-api-contract.md)
now selects regular Web API reads with an operator-owned app and optional unlisted
distribution. The earlier no-app-grant requirement and hosted-browser proposal
below are preserved as discussion history, not the current implementation scope.

Implementation clarification, 2026-11-09: the Owner explicitly answered
**“No—there must be no Slack app grant or installation.”** This adds the
stronger condition discussed below. The user-only OAuth route therefore does
not satisfy the current implementation request. The
[hosted-session proposal](slack-hosted-session-proposal.md) records an alternative
requiring an explicit decision, a new bounded contract and real Slack validation.

## Follow-up: remote, browser-only user authorization — 2026-11-09

The Owner's current requirements are to authorize Slack for a remotely hosted
Patchbay installation without a bot in the workspace, a CLI on the browsing
computer, or terminal commands on the server. **User-only Slack OAuth satisfies
all three.** A registered Slack app and workspace authorization are separate
requirements; neither implies creating a bot user. Requiring no app registration
or workspace app approval would be a fourth, stronger condition.

| Requirement | Supported route |
| --- | --- |
| No bot in the workspace or invited into channels | Configure only User Token Scopes, omit bot scopes and the optional bot-user feature, and obtain a user token. |
| No client-side CLI | Redirect the ordinary browser to Slack's consent page and back to Patchbay. |
| No terminal commands on the server | Configure the app through Slack's website and Patchbay's existing dashboard app form. Patchbay performs the token exchange. |

The official manifest schema makes `features.bot_user` and
`oauth_config.scopes.bot` optional, independently of
`oauth_config.scopes.user`. Slack's Bolt documentation also describes absent bot
installation details when no bot scopes are requested.
([manifest schema](https://docs.slack.dev/reference/app-manifest/),
[botless installation details](https://docs.slack.dev/tools/bolt-js/concepts/authenticating-oauth/#user-tokens))

Slack's dedicated user flow redirects to
`https://slack.com/oauth/v2_user/authorize` and exchanges the returned code at
`https://slack.com/api/oauth.v2.user.access`. The method documentation explicitly
supports requesting only user scopes, without bot scopes. The ordinary OAuth
flow can also request only `user_scope`, but Patchbay's current hosted-MCP
recipe already uses the dedicated user flow.
([user-token method](https://docs.slack.dev/reference/methods/oauth.v2.user.access/),
[OAuth flow](https://docs.slack.dev/authentication/installing-with-oauth/#v2-user-access),
[Patchbay recipe](../../packages/services/src/provider-definitions/slack.ts))

User tokens act as the authorizing member, within granted scopes and Slack
access. One grant can cover many channels; it is not bound to one selected
channel. For example, Slack documents `conversations.history` with a user token
as covering public conversations and private conversations the user belongs to,
whereas a bot token's access depends on the bot's membership. Neither route
grants arbitrary private-channel access.
([user authority](https://docs.slack.dev/authentication/tokens/#user),
[history access comparison](https://docs.slack.dev/reference/methods/conversations.history/#usage-info))

### What the current dashboard can already do

The current source routes **Use Slack app OAuth** to the catalog OAuth setup.
Its dashboard form displays the installation callback and accepts the app's
Client ID and Client Secret; **Authorize / reconnect** redirects the browser to
Slack. The token parser requires a Slack user token and rejects a bot token.
This path does not invoke the local login helper. This is source evidence, not
a completed real Slack consent test.
([creation route](../../apps/server/src/routes/_protected/connections/new/app/index.tsx),
[OAuth dashboard](../../apps/server/src/components/connections/upstream-oauth-manager.tsx),
[user-token validation](../../packages/services/src/upstream-oauth-token.ts))

For the existing hosted-MCP path, the concrete browser-only setup is:

1. In Slack's app website, create an internal app in the intended workspace,
   or use a suitable Marketplace-published app.
2. Add the callback shown by Patchbay under OAuth & Permissions → Redirect
   URLs. Add the permissions shown by Patchbay under **User Token Scopes**.
   Configure no Bot Token Scopes or bot-user feature.
3. In Patchbay's app form, save that app's Client ID and Client Secret, then
   authorize as the intended Slack user and confirm the returned grant.
4. Create another named Connection for another workspace/user.

Slack app creation and callback registration can be reused for further users
in the same eligible workspace. Patchbay derives the callback from dashboard
origin, issuer and app ID, rather than Connection ID. App credentials are
currently saved per Connection, so another Connection still needs its app
configuration entered. These steps require neither a CLI nor a server terminal;
Patchbay does not currently supply a shared app identity.
([implemented setup guidance](../../packages/services/src/provider-definitions/slack.ts),
[callback derivation](../../packages/services/src/oauth-guidance.ts),
[per-Connection app form](../../apps/server/src/components/connections/upstream-oauth-manager.tsx))

### Multiple workspaces and the remaining app requirement

Slack's hosted MCP accepts internal or Marketplace-published apps and explicitly
excludes unlisted distributed apps. A registered app is required; Dynamic
Client Registration is unsupported. A bot is a separate optional addition.
For several unrelated workspaces, separate internal apps per workspace are a
practical route with the current recipe; a suitable Marketplace app can instead
serve multiple workspaces. This recommendation follows the published app
boundaries, rather than a claim that all intended workspaces have approved it.
([MCP eligibility and authentication](https://docs.slack.dev/ai/slack-mcp-server/),
[workspace/distribution model](https://docs.slack.dev/app-management/distribution/))

The wider Slack Web API supports unlisted distribution with OAuth tokens for
each workspace/user. Therefore the hosted-MCP restriction must not be described
as a blanket prohibition on multi-workspace Slack OAuth. A separate Web API
adapter could use that route, subject to Slack's distribution rules and
method-specific permissions and limits; the current Patchbay OAuth recipe
calls hosted MCP instead.
([distribution options](https://docs.slack.dev/app-management/distribution/#unlisted-distributed-apps),
[current target](../../packages/services/src/provider-definitions/slack.ts))

App authorization still follows workspace policy. Members may normally install
apps, while Owners can require approval or restrict them. Botless user OAuth
does not bypass those controls. To give every future Patchbay installation an
immediate **Connect → authorize** experience without the operator registering
an app, Patchbay would need to supply an eligible app identity and a deliberate
callback/secret distribution arrangement. That is a product/infrastructure
proposal, not an implemented or approved solution.
([workspace approval](https://slack.com/help/articles/222386767-Manage-app-approval-for-your-workspace),
[registered redirect requirements](https://docs.slack.dev/authentication/installing-with-oauth/#asking))

A stable HTTPS callback must be registered for the app. **Inference from the
redirect flow:** the browser must be able to reach that callback; this is not
an inbound Slack webhook requirement. The ordinary server-side exchange needs
outbound access to Slack. A dashboard reachable through a private network can
therefore be architecturally compatible, but the exact installation and real
consent must still be tested.
([browser redirect and server exchange](https://docs.slack.dev/authentication/installing-with-oauth/#asking))

### Other authentication mechanisms checked

Slack's **Sign in with Slack** OpenID flow proves identity and returns profile
information. Its `openid`, `profile` and `email` scopes do not authorize message
history/search; Slack requires separate flows for non-OpenID permissions. It
is not a replacement for Slack user authorization.
([OpenID flow and scope separation](https://docs.slack.dev/authentication/sign-in-with-slack/))

The live hosted-MCP metadata advertises authorization-code, refresh-token and
JWT-bearer grants, with `client_secret_post` and S256. It advertises neither a
device-code grant nor a dynamic-registration endpoint. No general documented
Slack device-authorization flow was found in the official authentication docs;
that is a scoped research result, not proof that no internal Slack mechanism
exists. A device code would not remove the need for an app identity anyway.
([live authorization metadata](https://mcp.slack.com/.well-known/oauth-authorization-server),
[official authentication index](https://docs.slack.dev/authentication/))

If the stronger requirement is to avoid app authorization entirely, a
server-owned browser displayed inside the dashboard is a technically plausible
proposal: noVNC can provide browser-based control of a remote desktop. It would
need a separate design and real Slack/SSO validation. Patchbay's accepted local
handoff decision explicitly chose a local connector instead of a streamed
server browser; this research does not override it.
([noVNC capabilities](https://novnc.com/info.html),
[accepted local handoff](../adr/0023-local-slack-login-handoff.md))

Opening an ordinary Slack popup from Patchbay cannot itself export the user's
Slack session to the server: browser origin isolation prevents Patchbay from
reading Slack's page storage, and HttpOnly cookies cannot be read by page
JavaScript. Session extraction requires a privileged capture mechanism.
([origin isolation](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy),
[HttpOnly](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie#httponly))

There is also a new reliability constraint on session reuse: Slack says
workspaces/Enterprise organizations created after 2026-10-19 automatically
enable Device Bound Session Credentials, and warns that enabling it can disrupt
integrations relying on long-lived cookies. Whether the existing raw HTTP
session adapter can operate for a particular DBSC-enabled account is unverified;
this is not evidence that it has already failed on the Owner's workspace.
([Slack DBSC documentation](https://slack.com/help/articles/56154497058195-Manage-session-security-with-Device-Bound-Session-Credentials))

This follow-up checked current source and official documentation. No real user
consent, workspace approval, app creation, token exchange, remote deployment or
Slack account was accessed. Existing November 7 findings are retained below as
historical research; they do not establish current account acceptance.

## Research recorded on 2026-11-07

Researched on 2026-11-07 against Slack's current documentation, public OAuth
metadata, Executor source and Patchbay's bundled definition. This is research,
not a new implementation decision or evidence of real account acceptance.

## Answer

An Executor-style “Connect Slack → authorize” experience is possible without
the person connecting creating an app or inviting a bot into channels. The
provider supplies a registered Slack app; OAuth grants that app access as the
person. Slack describes OAuth as its app installation flow, so authorizing can
also install the app in the same interaction. If the app is already installed,
Slack instead prompts the person to connect their account. These distinctions
explain how setup can feel like authorization alone.
([OAuth installation](https://docs.slack.dev/authentication/installing-with-oauth/),
[connecting an existing app](https://slack.com/help/articles/202035138-Add-apps-to-your-Slack-workspace))

| Requirement | Can the connecting person avoid it? |
| --- | --- |
| Create and configure a developer app | Yes, when the integration operator supplies its registered app. Slack's own Claude plugin is a documented example with a supplied client ID. |
| Add a bot to each channel | Yes, with user OAuth. User tokens act with the person's Slack access and granted scopes. |
| Authorize an app to access Slack | OAuth still grants app access. Existing installation or pre-approval can make this appear as account connection alone. |
| Follow workspace approval policy | No. Approval and restrictions still apply to the app and its requested permissions. |

Sources: [Slack plugin configuration](https://docs.slack.dev/ai/slack-mcp-server/connect-to-harnesses/#using-the-slack-skills-plugin),
[user tokens](https://docs.slack.dev/authentication/tokens/#user-tokens),
[app connection and installation](https://slack.com/help/articles/202035138-Add-apps-to-your-Slack-workspace),
[app approval](https://slack.com/help/articles/222386767-Manage-app-approval-for-your-workspace/).

## Executor's implementation

Executor's v1 source, pinned to
`141bc4ae81e2a9a7e3506ec5094a5443c9dd55d9`, builds a host-operated Slack
OAuth client from server-side `FIRST_PARTY_SLACK_CLIENT_ID` and
`FIRST_PARTY_SLACK_CLIENT_SECRET` bindings. It uses Slack's user authorization
and user-token endpoints and the `https://mcp.slack.com` resource. The shared
OAuth client-selection UI prefers host-operated clients for a connection with
“nothing to paste”; its separate bring-your-own setup asks the person to create
an app and copy credentials.
([host-operated client registry](https://github.com/UsefulSoftwareCo/executor/blob/141bc4ae81e2a9a7e3506ec5094a5443c9dd55d9/apps/cloud/src/engine/first-party-oauth-clients.ts),
[client selection](https://github.com/UsefulSoftwareCo/executor/blob/141bc4ae81e2a9a7e3506ec5094a5443c9dd55d9/packages/react/src/plugins/use-effective-oauth-client.tsx),
[bring-your-own setup](https://github.com/UsefulSoftwareCo/executor/blob/141bc4ae81e2a9a7e3506ec5094a5443c9dd55d9/packages/react/src/components/oauth-app-setup.ts))

The September 15, 2026 change “Hide built-in Slack OAuth option” adds
`unlisted: true`, citing Marketplace approval outside the app's workspace and
retaining resolution for existing connections. Current v2 source retains that
restriction. This is application registry visibility, not proof of the Slack
app's Marketplace status or deployed behavior. The code supports the user's
recollection of hosted authorization; their actual version, approvals and grant
remain unverified.
([hide change](https://github.com/UsefulSoftwareCo/executor/commit/10ec56ef6df2110beca1e7d30979680bbfb42e72),
[pinned v2 registry](https://github.com/UsefulSoftwareCo/executor/blob/2f4c398f3906e0570f0e25a16fa3602329baba29/apps/hosted/server/src/implementation/first-party-oauth.ts))

## Slack's boundaries

Slack's hosted MCP requires a registered app and does not support Dynamic
Client Registration. Only internal apps and Marketplace-published apps may use
it; unlisted distributed apps are explicitly excluded. An ordinary internal
app is associated with one workspace, so it is not a general way to connect
unrelated workspaces. Each workspace/account grant must be authorized through
an eligible app.
([MCP app identity](https://docs.slack.dev/ai/slack-mcp-server/#app-identity),
[MCP eligibility](https://docs.slack.dev/ai/slack-mcp-server/#security-concerns),
[distribution](https://docs.slack.dev/app-management/distribution/))

User tokens represent workspace members. Subject to scopes, they can read the
channels and conversations the person can see; writes act as that person.
Slack explicitly gives public-channel history as an example that does not
require joining each public channel. This does not grant access to every
private channel or every workspace where that person has an account. A user
grant and a bot's channel membership are different access models.
([user-token permissions](https://docs.slack.dev/authentication/tokens/#user-tokens))

By default members can install apps, but Owners can require approval or restrict
apps. Pre-approved apps can be installed by members; restricted apps cannot be
installed or requested. Therefore inability to invite a channel bot need not
prevent user OAuth, while inability to authorize the relevant app at workspace
level can prevent it. Whether Executor was already installed or approved in
the user's workspace is unverified.
([default installation permissions](https://slack.com/help/articles/202035138-Add-apps-to-your-Slack-workspace),
[approval policy](https://slack.com/help/articles/222386767-Manage-app-approval-for-your-workspace/))

## What this means for Patchbay

Patchbay currently uses the operator's preregistered app, an exact installation
callback, S256 and `client_secret_post`. Its app-creation requirement is the
implemented setup choice, rather than a requirement that every Slack user must
create an app. Access Groups continue to select tools from Connections; they
do not replace Slack authorization or grant channel access.
([bundled definition](../../packages/services/src/provider-definitions/slack.ts),
[domain glossary](../../CONTEXT.md))

**Inference:** removing app setup for arbitrary installations would require a
provider-operated eligible app and a callback/client strategy. A
Marketplace-approved Patchbay app could supply the identity across unrelated
workspaces. A hosted confidential OAuth service could retain its secret and
use a registered common callback; that adds an external operational component
and requires a deliberate product decision. It is not achieved by merely
making the existing client-ID and secret fields optional.
([MCP requirements](https://docs.slack.dev/ai/slack-mcp-server/),
[registered redirects](https://docs.slack.dev/authentication/installing-with-oauth/#1-request-scopes))

A hosted broker is not inherently necessary for all Slack clients. Slack now
documents public-client PKCE: code exchange without a secret, secretless
desktop-token refresh, and custom-scheme or `localhost` redirects. Enabling it
is a one-way app setting, desktop redirects cannot request bot scopes, and
refresh tokens for PKCE-enabled apps expire after 30 days. PKCE still requires
a registered app and does not permit arbitrary remote callback URLs.
([PKCE](https://docs.slack.dev/authentication/using-pkce/),
[registered redirects](https://docs.slack.dev/authentication/installing-with-oauth/#1-request-scopes))

There is a compatibility detail to verify before choosing that route: the live
MCP authorization-server metadata advertises only `client_secret_post`, even
though Slack's MCP overview points desktop clients to PKCE and its general
PKCE example uses `oauth.v2.access` without a secret. The current Patchbay
recipe deliberately follows that metadata. No real registered-client exchange
was attempted in this research, so secretless operation through Patchbay's
hosted-MCP profile remains unverified.
([live metadata](https://mcp.slack.com/.well-known/oauth-authorization-server),
[MCP authentication](https://docs.slack.dev/ai/slack-mcp-server/#authentication-and-token-handling),
[PKCE exchange](https://docs.slack.dev/authentication/using-pkce/#pkce-flow))

No workspace settings, app installation, real token, Slack consent or historical
Executor account state was inspected. No production behavior was changed.

## Browser-session alternative: shaharia-lab/slackcli

The Owner subsequently suggested [slackcli](https://github.com/shaharia-lab/slackcli).
This audit read source only. Latest published release is
[v0.19.0](https://github.com/shaharia-lab/slackcli/releases/tag/v0.19.0), pinned
to `d00e0a4cc714b8c4305b06c57fc58e879d657b70`; current `main` is
`9ea4996ba9ae0652c7cb2d0d072a7385c64d23bb`. The following source links pin
that main revision. It is six commits ahead, including browser-origin and
credential-file hardening, so release binaries must not be assumed to contain
all the safeguards described by current source.
([release-to-main comparison](https://github.com/shaharia-lab/slackcli/compare/d00e0a4cc714b8c4305b06c57fc58e879d657b70...9ea4996ba9ae0652c7cb2d0d072a7385c64d23bb))

This is a technically different route from Slack's hosted MCP: it reuses a
signed-in browser session rather than issuing an OAuth app grant. `login-auto`
launches a local Chromium-family browser with a dedicated persistent profile,
then uses Chrome DevTools Protocol to capture the `xoxd` session cookie and
workspace `xoxc` API tokens from requests and `localConfig_v2`. It validates
each captured workspace with `auth.test`, then saves it. A first login requires
the person to sign in; headless recapture requires an existing valid session.
There is no developer-app setup in this browser path.
([browser capture](https://github.com/shaharia-lab/slackcli/blob/9ea4996ba9ae0652c7cb2d0d072a7385c64d23bb/src/lib/browser-auth.ts),
[login orchestration](https://github.com/shaharia-lab/slackcli/blob/9ea4996ba9ae0652c7cb2d0d072a7385c64d23bb/src/lib/auth.ts))

The browser transport posts to the selected workspace's `/api/<method>` with
the `xoxc` token in the request body, URL-encoded `d` cookie, Slack web-client
Origin and its own User-Agent. It uses Slack web APIs, including undocumented
ones, rather than `mcp.slack.com`. Current source validates the workspace
origin before sending credentials and disables automatic redirect following.
This does not establish that every workplace permits session reuse, or that
all intended accounts and methods work. No real session was tested.
([transport](https://github.com/shaharia-lab/slackcli/blob/9ea4996ba9ae0652c7cb2d0d072a7385c64d23bb/src/lib/slack-client.ts))

Concrete integration constraints:

- **Workspace selection:** `login-auto` enrolls every signed-in workspace;
  `--workspace-url` selects the opening page, not an enrollment allowlist. It
  has no `--json` or named-profile option. Ordinary API commands accept
  `--workspace`; selection precedence is explicit flag, `SLACKCLI_WORKSPACE`,
  standard token environment variables, then stored default. Patchbay would
  need explicit selection when creating each Connection.
  ([auth commands](https://github.com/shaharia-lab/slackcli/blob/9ea4996ba9ae0652c7cb2d0d072a7385c64d23bb/src/commands/auth.ts),
  [selection](https://github.com/shaharia-lab/slackcli/blob/9ea4996ba9ae0652c7cb2d0d072a7385c64d23bb/src/lib/auth.ts))
- **Credential ownership:** configuration is hardcoded under
  `homedir()/.config/slackcli/workspaces.json`; there is no config-directory
  flag or environment setting. The browser profile alone has an override.
  Secrets default to plaintext in the private file, with an optional macOS
  Keychain backend. `auth list --json` and `whoami --json` omit secrets; there
  is no credential-export command. Internal `authenticateAuto` returns saved
  configurations, but also persists them. Direct import of source is a custom
  integration, not a documented SDK contract.
  ([storage](https://github.com/shaharia-lab/slackcli/blob/9ea4996ba9ae0652c7cb2d0d072a7385c64d23bb/src/lib/workspaces.ts),
  [secret backends](https://github.com/shaharia-lab/slackcli/blob/9ea4996ba9ae0652c7cb2d0d072a7385c64d23bb/src/lib/secret-store.ts),
  [package entry](https://github.com/shaharia-lab/slackcli/blob/9ea4996ba9ae0652c7cb2d0d072a7385c64d23bb/package.json))
- **Subprocess interface:** documented read and write commands return JSON to
  stdout with `--json`; progress goes to stderr, and failures have a structured
  stderr error plus a nonzero exit. The package entry parses CLI arguments on
  import. A subprocess adapter would need pinned commands and schemas,
  explicit workspace selection, bounded execution and output, and update
  notification disabled; it should not expose arbitrary commands to consumers.
  ([scripting contract](https://github.com/shaharia-lab/slackcli/blob/9ea4996ba9ae0652c7cb2d0d072a7385c64d23bb/docs/user-guide/scripting.md),
  [entry point](https://github.com/shaharia-lab/slackcli/blob/9ea4996ba9ae0652c7cb2d0d072a7385c64d23bb/src/index.ts))
- **Retry and side effects:** browser calls retry HTTP 429 for every method;
  network/5xx failures retry only an explicit read allowlist. Defaults permit
  three retries and 120 seconds of aggregate delay. The inspected conversation
  read path fetches history/replies and user information; it does not mark
  messages read. Joining and marking read are separate write commands. These
  behaviors need explicit compatibility with Patchbay's tool classifications
  and retry contract.
  ([retry policy](https://github.com/shaharia-lab/slackcli/blob/9ea4996ba9ae0652c7cb2d0d072a7385c64d23bb/src/lib/retry.ts),
  [conversation commands](https://github.com/shaharia-lab/slackcli/blob/9ea4996ba9ae0652c7cb2d0d072a7385c64d23bb/src/commands/conversations.ts))

**Inference:** this can satisfy the desired “sign in without creating an app”
experience, but needs a separate browser-session credential path. A bounded
Patchbay design could import an explicitly selected workspace session through
Owner-only management, save its credentials in Patchbay's encrypted store and
expose fixed, typed Slack tools through the shared service layer and live
Access Group checks. It must not publish every discovered workspace or let a
consumer choose arbitrary host profiles. Browser launch happens on the CLI's
host, so remote/headless installations also need a local login/import route.
Session expiration requires reconnection rather than assuming OAuth refresh
tokens exist. This paragraph proposes a route; it does not approve or implement
it. No third-party code was executed and no Slack account was accessed.
