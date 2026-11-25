# Slack sign-in inside a hosted Patchbay dashboard

Not selected, 2026-11-11: the Owner accepted trying workspace app authorization.
The [Slack Web API contract](slack-web-api-contract.md) implements remote browser
OAuth without a server browser; the proposal below remains historical.

Status: proposal, 2026-11-09. No production implementation or Slack account
acceptance is claimed. This follows the Owner's explicit clarification that
there must be no Slack app grant or workspace app installation, in addition to
no bot, no client-side CLI, and no manual server commands when connecting.

## The authentication boundary

Slack's supported user OAuth satisfies the no-bot and no-CLI requirements, but
it still grants access to a registered app. The Owner has rejected that grant,
so making OAuth the default would not satisfy the requested behavior.
([user authorization](https://docs.slack.dev/authentication/installing-with-oauth/#the-user-centric-flow-the-oauthv2useraccess-method),
[existing investigation](slack-authorization-research.md))

The proposed alternative is normal Slack web sign-in in a browser owned by
Patchbay, displayed and controlled through the protected dashboard. Patchbay
would hold a Slack web session, rather than a scoped OAuth app grant. This is
an unofficial integration and cannot be represented as Slack's supported OAuth
authorization flow.

The accepted [local handoff decision](../adr/0023-local-slack-login-handoff.md)
explicitly selected a local connector instead of a streamed server browser.
This proposal would replace that setup architecture for hosted use. It does
not change the decision, silently reinterpret the current contract, or authorize
publishing a new implementation issue.

## Proposed user flow

1. An authenticated Owner chooses **Add connection → Slack → Sign in**.
2. Patchbay starts a fresh isolated server browser for that attempt and shows
   its display inside the dashboard. The Owner signs in normally, including
   supported MFA/SSO steps. No desktop launcher or terminal is involved.
3. The browser stays open after detecting an existing workspace. The Owner
   explicitly chooses the intended workspace and Slack user and presses
   **Connect this account**. A separate attempt starts fresh for another account.
4. Patchbay verifies the selected identity and creates one named Connection.
   Connecting grants no consumer access automatically; existing Access Group
   policies govern subsequent MCP discovery and dispatch.
5. Expired sessions require the same explicit dashboard sign-in flow.

The proposal uses Chromium's display/input protocol directly. It does not
require a separate VNC service or expose a raw browser-debugging endpoint.
Browser control belongs only to the initiating Owner session and expires on
cancel, timeout, logout or revocation.
([Chromium display protocol](https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-startScreencast),
[Chromium input protocol](https://chromedevtools.github.io/devtools-protocol/tot/Input/))

## Evidence and remaining feasibility gate

A synthetic local probe on 2026-11-09 demonstrated JPEG display streaming,
mouse and keyboard sign-in, authenticated reads using an HttpOnly cookie, and
session continuity after restarting the server browser. It used a temporary
fixture and private throwaway profile, then closed the browser and removed the
profile. It visited no Slack account and used no real credentials. The machine's
existing development Chromium was used; current production releases do not
bundle it. This establishes the browser mechanics only.

Slack now documents Device Bound Session Credentials and warns that cookie-based
integrations can be disrupted. Therefore the implementation must not assume
copying cookies to the current raw HTTP adapter is sufficient. The first
provider acceptance gate is to establish that normal sign-in and fixed
read operations can run in the retained browser context, including the intended
workspace's SSO/session policy. No attempt will disable those provider controls.
([Slack session binding](https://slack.com/help/articles/56154497058195-Manage-session-security-with-Device-Bound-Session-Credentials))

Before production implementation, the bounded contract must specify browser
packaging for supported targets, process limits and cleanup, per-Connection
profile custody, encrypted durability/backup and reconnect-on-restore behavior,
network restrictions, and how each fixed tool preserves the existing final
authorization check and single outbound invocation. Consumer tools must never
accept arbitrary browser URLs, JavaScript or debugging commands.

The existing public verification seam can cover Owner-session isolation,
fresh-account selection, explicit completion, cancellation/expiry/revocation,
browser failure/restart, protected credential custody and live Access Group
enforcement using a synthetic login/API fixture. Real Slack sign-in, channel
and DM access, SSO compatibility and packaging remain separate acceptance.

## Decision requested

Confirm whether the Owner wants this unofficial, server-hosted browser-session
integration in place of app authorization. If accepted, record the replacement
decision and bounded delivery contract before implementing it. If a supported
Slack API authorization flow is required instead, the no-app-grant condition
must change; implementation alone cannot remove Slack's grant requirement.
