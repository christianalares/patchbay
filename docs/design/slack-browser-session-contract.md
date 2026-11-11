# Slack browser sessions

Issue [#51](https://github.com/christianalares/patchbay/issues/51), accepted by the
Owner's request to use ordinary Slack sign-in and SlackCLI. This supplements the
[upstream profiles contract](upstream-profiles-contract.md) with the
`slack-browser` adapter and `slack-session` credential. Official Slack app OAuth
remains available through **Use Slack app OAuth**.

## Sign-in and selection

The default dashboard sign-in now uses the optional local connector described in
the [local login contract](slack-local-login-contract.md). Install the macOS
launcher once with `patchbay slack install-helper --url HTTPS_PATCHBAY_ORIGIN`,
then **Sign in to Slack** opens a protected Owner handoff and the local Slack
login browser. Workspace selection and completion return automatically to
Patchbay, including when its server runs elsewhere. Other platforms can start
the same flow with `patchbay slack connect --url HTTPS_PATCHBAY_ORIGIN`.
The following direct file-import flow remains available under **Import an
existing browser session**.

Install [SlackCLI](https://github.com/shaharia-lab/slackcli) v0.19.0 on the
computer where sign-in will occur. Run `slackcli auth login-auto`, or
`patchbay slack login --executable /absolute/path/to/slackcli`. Complete normal
sign-in on Slack's website. Patchbay never accepts a Slack password.

SlackCLI captures browser-session credentials and saves every discovered
workspace in its own store. Patchbay does not run SlackCLI for consumer calls.
In **Connections → Add connection → Slack**, refresh and explicitly select a
workspace/user. Each selection creates one Connection with no consumer grants.
Access Groups subsequently select tools; Slack determines the channels the
connected user can access. This does not grant access to channels the user
cannot see or replace workspace policy.

The dashboard reads the server account's default
`~/.config/slackcli/workspaces.json`, or a startup `--slackcli-file PATH`.
Only browser profiles using the file backend are supported. Parent directory
and regular single-link file must be owned by the service user and private
(0700/0600); symlink files, oversized stores (over 1 MiB) and JSON deeper than
32 levels are rejected. Responses contain profile metadata, never credentials.
Selection pins a whole-file revision and fails if that revision changes before
import. Refresh explicitly discards that selection. There is no implicit
profile/default/environment fallback or bulk import.

For a remote/headless server, sign in locally and use a verified online Owner
CLI target:

```sh
patchbay slack profiles --json
patchbay slack import --workspace EXACT_PROFILE --profile OWNER_PROFILE --name "Slack work"
```

`--slackcli-file` can select a different private local store. Remote imports
send only that selected session over the existing authenticated management
connection, after verifying installation identity. Reconnect adds `--id UUID
--revision N`; user/workspace changes require a separate Connection. Secrets
never belong in argv. The protected management operations are
`GET slack-cli/profiles`, `POST slack-cli/connect`, and
`POST connections/slack-session` under `/api/management/v1/`.

## Custody, verification and transport

Before any save, bounded `auth.test` must confirm the selected workspace and
user. Failed verification preserves the previous Connection. The saved
principal is immutable across reconnects; successful same-principal reconnects
retain the Connection ID and grants. Session credentials use the installation's
existing authenticated encryption and durable key. Restart needs no sign-in.
A restored Connection still requires the existing Owner review and bounded test.

Production credentials go only to their exact HTTPS workspace origin under
`*.slack.com` (including enterprise workspace origins). Userinfo, custom ports,
paths, queries, fragments, the generic app.slack.com host and foreign hosts
are rejected. The existing DNS/address boundary denies private or special
addresses in public mode. Each request posts the workspace token and encoded
session cookie to one fixed method. Redirects, automatic retries and credential
fallback are forbidden. Existing cancellation, admission, outbound handoff and
live authorization checks apply. Responses are bounded to 4 MiB wire/decoded
and 32 JSON levels; credentials are removed from provider results and errors
are translated safely. The literal-loopback-only `--dev-catalog` test mode
also permits explicitly internal plaintext Slack fixtures; production mode
does not accept those origins.

Available tools list channels, read channel history/thread replies, search
messages, read a user profile, post a message and add/remove reactions. Tool
arguments cannot select an API method, executable, profile, credentials or
host. Reads do not join channels or mark them read. Provider read-only hints
still require Owner classification under Patchbay's existing policy.

Browser sessions use an unofficial Slack API and are not OAuth grants with
refresh tokens. Invalid/revoked sessions stop consumer calls until explicit
reconnect. Check Slack before retrying an uncertain write. Disconnecting
Patchbay does not log out or remove SlackCLI's own browser profile and session
file; manage those separately with SlackCLI/Slack. Session compatibility and
workspace restrictions require real-account acceptance, separately from fixture
checks. The [research note](slack-authorization-research.md) records the pinned
source/release differences; this is a file-format integration, not an imported
SlackCLI SDK.
