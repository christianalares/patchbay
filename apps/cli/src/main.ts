#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { installationStatusSchema } from '@patchbay/contracts'
import { defaultServerPort } from '@patchbay/services'
import { isOperationError, OperationError, tryCatch } from '@patchbay/utils'
import { accessGroupCommand } from './access-group-command.js'
import { activityCommand } from './activity-command.js'
import { authCommand } from './auth-command.js'
import { backupCommand } from './backup-command.js'
import { catalogCommand } from './catalog-command.js'
import { connectionCommand } from './connection-command.js'
import { consumerCommand } from './consumer-command.js'
import { credentialCommand } from './credential-command.js'
import { oauthClientCommand } from './oauth-client-command.js'
import { operatorCommand } from './operator-command.js'
import { ownerCommand } from './owner-command.js'
import { serviceCommand } from './service-command.js'
import { slackCommand } from './slack-command.js'
import { toolPolicyCommand } from './tool-policy-command.js'

async function main() {
  const [command, ...args] = process.argv.slice(2)

  if (!command || command === '--help' || command === '-h' || args.includes('--help')) {
    process.stdout.write(`Patchbay — start and inspect one installation

  patchbay backup export --url URL|--profile NAME --output NEW_PRIVATE_FILE [--backup-secret-stdin|--backup-secret-file PATH] [--password-stdin|--password-file PATH] [--json]
  patchbay backup restore --input FILE --data-dir NEW_ABSOLUTE_PATH --origin URL [--from-sqlite] [--backup-secret-stdin|--backup-secret-file PATH] [--password-stdin|--password-file PATH] [--yes] [--json]
  patchbay backup review-workspace [--data-dir PATH] --workspace UUID [--acknowledge DIGEST] [--json]
  patchbay backup repairs --url URL|--profile NAME [--json]
  patchbay backup review-group|review-connection|review-catalog --url URL|--profile NAME --input-stdin [--json]
  patchbay backup export [--data-dir PATH] --output NEW_PRIVATE_FILE [--origin URL] [--backup-secret-stdin|--backup-secret-file PATH] [--json]
  patchbay catalog list|source-preview|source-set|refresh|create-preview|create|fork|withdraw --profile NAME [--input-stdin] [--json]
  patchbay catalog setup-guidance|setup-prompt --profile NAME --input-stdin [--json]
  patchbay catalog update-preview|update-prepare|update-apply|update-cancel --profile NAME --input-stdin [--json]
  patchbay catalog import --profile NAME --document PATH [--id LOCAL_UUID --revision N] [--json]
  patchbay activity list --profile NAME [--group-id UUID] [--authorization-id ID] [--connection-id UUID] [--tool-id UUID] [--correlation-id UUID] [--outcome CATEGORY] [--from ISO_UTC] [--to ISO_UTC] [--limit 1-100] [--cursor CURSOR] [--json]
  patchbay service install [--slackcli-file PATH] [--service-dir PATH] [--data-dir PATH] [--host HOST] [--port PORT] [--origin URL] [--activity-trusted-proxies IP,IP] [--public-origin HTTPS_ORIGIN --public-port PORT (--public-access-group UUID | --public-bot UUID)] [--json]
  patchbay service status|start|stop|restart|uninstall [--service-dir PATH] [--json]
  patchbay serve [--data-dir PATH] [--host HOST] [--port PORT] [--origin URL] [--mcp-origin URL --mcp-port PORT] [--activity-trusted-proxies IP,IP] [--public-origin HTTPS_ORIGIN --public-port PORT (--public-access-group UUID | --public-bot UUID)] [--slackcli-file PATH] [--dev-consumer-oauth] [--dev-upstream-oauth] [--dev-catalog]
  patchbay slack connect --url HTTPS_ORIGIN [--no-browser] [--id UUID] [--executable PATH] [--browser PATH] [--json]
  patchbay slack install-helper --url HTTPS_ORIGIN [--executable PATH] [--browser PATH] [--json]
  patchbay slack login [--executable ABSOLUTE_PATH] [--json]
  patchbay slack profiles [--slackcli-file PATH] [--json]
  patchbay slack import --workspace PROFILE --profile OWNER_PROFILE [--name NAME] [--id UUID --revision N] [--slackcli-file PATH] [--json]
  patchbay status [--url URL] [--json]
  patchbay auth login --url URL --profile NAME [--token-stdin] [--allow-insecure-http] [--cli-dir PATH] [--json]
  patchbay auth logout [--profile NAME] [--cli-dir PATH] [--json]
  patchbay consumer login --resource URL --profile NAME [--consumer-dir PATH] [--no-browser] [--json]
  patchbay consumer search --profile NAME [--query TEXT] [--connection-id UUID] [--cursor CURSOR] [--limit 1-50] [--json]
  patchbay consumer describe --profile NAME --connection-id UUID --tool-id UUID [--json]
  patchbay consumer call --profile NAME --input-stdin [--json]
  patchbay consumer status|logout --profile NAME [--consumer-dir PATH] [--json]
  patchbay credential create|list|revoke --profile NAME [--input-stdin] [--id ID] [--output NEW_PRIVATE_FILE] [--json]
  patchbay owner change|logout-all --profile NAME [--input-stdin] [--json]
  patchbay operator setup [--data-dir PATH] [--output PRIVATE_FILE] [--json]
  patchbay operator recover --data-dir PATH [--output PRIVATE_FILE] [--json]
  patchbay operator invite [--data-dir PATH] --email ADDRESS [--json]
  patchbay operator signup [--data-dir PATH] --public-signup on|off [--json]
  patchbay owner setup [--data-dir PATH] [--identifier EMAIL] [--password-stdin] [--json]
  patchbay owner bootstrap [--data-dir PATH] [--output NEW_PRIVATE_FILE] [--json]
  patchbay owner recover --data-dir PATH [--identifier EMAIL] [--yes --password-stdin] [--json]
  patchbay connection create|list|inspect|edit|probe|remove --data-dir PATH --input-stdin [--id UUID] [--json]
  patchbay connection create|list|inspect|edit|probe|remove --profile NAME [--input-stdin] [--id UUID] [--json]
  patchbay connection add-scope|consolidate --profile NAME --id UUID --input-stdin [--json]
  patchbay connection replace-scope|remove-scope --profile NAME --id UUID --scope-id UUID --input-stdin [--json]
  patchbay connection import-openapi --profile NAME --id UUID --revision N --document PATH [--json]
  patchbay oauth-client list|register|remove --profile NAME [--input-stdin] [--id CLIENT_ID] [--output NEW_PRIVATE_FILE] [--json]
  patchbay tool-policy inspect|set|save|classify --profile NAME --connection-id UUID [--group-id UUID] [--tool-id UUID] [--input-stdin] [--json]
  patchbay access-group create|list|inspect|rename|remove|grant|remove-grant|authorizations|revoke-authorization|reveal|reset-access --profile NAME [--input-stdin] [--id UUID] [--connection-id UUID] [--authorization-id ID] [--output NEW_PRIVATE_FILE] [--json]

serve runs in the foreground; Ctrl-C stops it. Defaults: ~/.patchbay,
127.0.0.1:${defaultServerPort}. PATCHBAY_DATA_DIR, PATCHBAY_HOST, PATCHBAY_PORT, and
PATCHBAY_ORIGIN provide defaults; explicit flags take precedence.
Owner access follows the visited host. --origin advertises consumer OAuth.
With PostgreSQL, set DATABASE_URL and a stable AUTH_SECRET of at least 32 bytes.
A claimed database can serve multiple app processes with the same secret.
Stop all processes using the database before running operator setup or signup.
The --data-dir option is required for SQLite and file-backed PostgreSQL.
For --from-sqlite restore, use a dedicated empty target and the source key.
Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET and register /api/auth/callback/github
on that origin in your GitHub OAuth App. Public signup defaults to off. Use
operator signup with the server stopped to change the setting.
--mcp-origin and --mcp-port (or PATCHBAY_MCP_ORIGIN and PATCHBAY_MCP_PORT)
optionally set a dedicated collaborative human MCP listener. Its /mcp
protected resource advertises the dashboard origin as the authorization server.
To replace a linked Installation Operator, stop Patchbay, run operator recover
against the private data directory, and restart. Open /recovery on the configured
origin and confirm the replacement GitHub account. Workspace roles are preserved.
Activity uses the socket IP by default. --activity-trusted-proxies IP,IP (or
PATCHBAY_ACTIVITY_TRUSTED_PROXIES) trusts X-Forwarded-For only through those
proxy addresses, for Activity metadata only. Configure proxies to replace or
append the observed caller IP and isolate their backend. This does not change
authentication, request origins or rate limiting.
status reads the live server and never opens its database. JSON failures go to
stderr with a nonzero exit code. Native service commands manage only this host; --url and profiles are refused.
The macOS per-user LaunchAgent starts at login, survives terminal disconnect,
restarts after a crash, and stops at logout. Reboot resumes after login. Sleep
suspends availability. No root/sudo or before-login availability is provided.
Default private service config/logs: ~/.patchbay-service; choose --service-dir
for another independent service. Stop unloads it until start or next login.
Uninstall stops it and removes owned service files, preserving installation data.
Keep the installed Node and complete release at stable absolute paths.
Other hosts use foreground serve with their host supervisor or Docker.

Backup export encrypts a committed installation snapshot, key and published
identity. Keep its separate 16–1024 UTF-8-byte secret safe: no
reset, hint or escrow exists. Hidden export prompts confirm the backup secret.
Private secret files require owned regular single-link mode0600 files in private
storage. One terminal LF/CRLF is framing; spaces and Unicode are preserved.
Never put the backup secret or Owner password in argv or environment variables.
Two secret inputs cannot consume stdin together. Online export also requires a
Management Credential and the current Owner password on that request. --output
selects only a local new private file, never a server path. No backup is overwritten.
Online capture closes new mutation/tool handoffs briefly; status stays responsive.
Already dispatched provider work may finish once. Export never retries a tool.
For large/busy installations stop the server and export using its private data
and exclusive lock. --origin supplies recovery metadata only when needed for an
older/setup-only installation; hosting still uses serve configuration. Restore
requires a fresh absent absolute directory and an explicit origin. For an Owner
archive supply a new Owner password, complete Settings → Recovery review, and
enroll new management and consumer credentials. Collaborative installations use
stopped export, fresh local operator setup and stopped Shared Workspace policy
review. Workspace managers review and repair each Connection before use. Issue
fresh human authorizations and Bot tokens after recovery. --yes acknowledges authority
reset for scripts. Existing directories are never overwritten or merged; after
unconfirmed publication inspect the possible complete destination before retrying.
PostgreSQL backup commands use DATABASE_URL and the matching AUTH_SECRET.
File-backed installations require their original directory. Restore requires a dedicated empty destination database and an absent
private directory. Preserve both the database and staged files if publication
is unconfirmed. SQLite backup and restore use the default storage selection.

Owner recovery is local: stop Patchbay, run owner recover against its private
data directory, restart with that same directory, then sign in at /login.
The interactive identifier defaults to the existing one; the new password is
hidden. Every Owner browser session and Management Credential is revoked.
Unattended recovery requires --yes --password-stdin; passwords are never argv
or environment inputs. Recovery accepts no --url or remote profile and issues
no session or token. A missing installation key requires a complete backup.

Stopped-local Connection commands require a stopped server and current Owner password per
command. --input-stdin reads bounded JSON: {"password":"...","connection":{...}}
for create/edit, {"password":"..."} for list/inspect/probe, or
{"password":"...","revision":N} for remove. inspect/edit/probe/remove need --id.
Edit's connection includes the current revision. Never put passwords or saved
upstream secrets in arguments or environment variables. All receipts are JSON
without secrets. Saved credential values cannot be read back; omit the secret
on edit to retain an unchanged binding. See README for Connection settings.

Online commands use the running server and a Management Credential created in
Settings → CLI access, then auth login. Profiles bind the exact origin and
installation ID; default private storage is ~/.patchbay-cli (override --cli-dir).
Never put tokens in argv. --token-stdin reads a token, not an Owner password.
PATCHBAY_MANAGEMENT_TOKEN works only with an explicit --url and no profile.
Non-loopback HTTP transmits secrets without TLS and requires an explicit
--allow-insecure-http for that enrollment/profile. TLS verification stays on;
redirects are refused. auth logout erases locally and revokes remotely; an
outage erases locally but reports remote revocation as unconfirmed.

Activity list reads metadata from the running server, newest first, retained for
30 days. Outcomes: success, denied, tool-error, provider-error, cancelled,
timed-out, unknown-after-dispatch. Times are inclusive UTC ISO filters; cursors
require unchanged filters/page size. Call-time labels are display text; older
records can have null labels. Correlation IDs connect safe call errors to history.
No arguments/results/error bodies are available. Quiet installations prune expired
metadata at startup, on history reads and in a background sweep.

Online list/inspect/probe need no input. Create/edit use {"connection":{...}};
remove uses {"revision":N}. Use --input-stdin for bounded JSON, without Owner
password. Credential create takes {"label":"Laptop","days":30,"password":"..."}
and shows its token once in a terminal or a new private --output file. Ordinary
JSON excludes that token. Credential revoke needs --id from credential list.
Owner change takes {"identifier":"...","password":"NEW","currentPassword":"..."}
and revokes every Owner browser session/Management Credential; sign in again.
owner logout-all signs out browsers while keeping Management Credentials valid.
Every online command accepts --cli-dir and an enrolled --profile, or explicit
--url with PATCHBAY_MANAGEMENT_TOKEN. Recovery/host service controls stay local.

Access Group commands use authenticated online management. Create takes
{"name":"Work clients"}; rename takes {"name":"New name","revision":N}.
Grant takes {"revision":N,"mode":"all"} (or selected/read-only) with --id GROUP_ID --connection-id CONNECTION_ID;
remove-grant takes {"revision":N} with those same IDs. Remove takes {"revision":N}
with --id. Inspect returns the current revision and saved Connection modes.
List/inspect need no stdin; all writes require --input-stdin. Names are display
text, IDs remain stable on rename, and grants reference shared Connections.
tool-policy save --group-id GROUP --connection-id CONNECTION --input-stdin applies
{revision,mode,changes:[{toolId,definitionFingerprint,observationRevision,selected?,blocked?}]}
atomically, up to 50 tool edits. A stale edit rejects the whole save.
tool-policy inspect --group-id GROUP --connection-id CONNECTION shows exact current
fingerprints, observation and classification revisions, saved/invalidated approvals, Owner classification,
untrusted definitions, and effective reasons. set also takes --tool-id and JSON
{definitionFingerprint,observationRevision,revision,selected?,blocked?}; selection
and allow are one approval. classify takes --connection-id/--tool-id and JSON
{definitionFingerprint,observationRevision,classificationRevision,classification:"read-only"} (or unknown/mutating).
Classification is installation-wide for that exact Connection/tool definition.
Read-only never admits unknown/mutating tools through selection. Blocks win in all
modes. Probe the Connection and inspect again after a definition/stale-write error.
access-group authorizations --id lists independent consumer authorizations.
access-group revoke-authorization --id GROUP_ID --authorization-id ID revokes
only that listed Client Authorization, including its codes and refresh family.
Other authorizations and remembered group enrollment remain usable. A holder
of enrollment authority can deliberately authorize a new client again.
access-group reset-access --id --input-stdin takes
{"currentPassword":"...","revision":N,"generation":N} from access-group inspect.
It replaces the Enrollment Password and invalidates every old group proof,
interaction, code, access token and refresh family. The public URL, permissions,
Connections and other groups remain usable. Reset requires a terminal or new
private --output file; ordinary JSON contains only reset metadata. If its response
or output delivery is lost, do not reset again: use password-checked reveal.
access-group reveal --id --input-stdin takes {"currentPassword":"..."} and
requires a terminal or new private --output file. Never put Enrollment Passwords
in URLs, arguments, prompts or ordinary JSON. Share the public /mcp/GROUP_ID URL
separately.
OAuth client register accepts standard bounded metadata: application_type,
redirect_uris, client_name, token_endpoint_auth_method, grant_types,
response_types and scope. Use native for HTTP loopback callbacks; remote web
callbacks require HTTPS. Supported auth methods: none/client_secret_basic/
client_secret_post, grants: authorization_code/refresh_token, scopes: mcp and
optional offline_access. Confidential registration needs a terminal or new
private --output file; public clients (none) have no secret. List never returns
secrets; remove rejects a registration while authorizations remain active.
Upstream OAuth: connection oauth-guidance/oauth-prompt/oauth-setup/oauth-status/oauth-authorize/oauth-cancel/oauth-disconnect
require an online --url or --profile and --id. Setup takes {revision,setup} through
--input-stdin; disconnect takes {revision}, cancel takes {attemptId}. Authorization
opens a canonical dashboard handoff: the initiating Owner browser session must
complete and confirm it. App secrets stay in protected input; no token readback.
--dev-upstream-oauth permits controlled loopback HTTP upstream OAuth only.

Consumer OAuth requires an HTTPS origin. --dev-consumer-oauth is an explicit
HTTP development exception restricted to loopback host AND advertised origin.
It does not establish production transport or real-client acceptance.

Supply --public-origin and --public-port with one selector for a restricted
loopback listener. --public-access-group selects an existing Access Group on an
Owner installation and provides separate consumer OAuth. --public-bot selects
one existing collaborative Bot and serves only /mcp with its Bot tokens. The
operator forwards HTTPS to the separate port. See docs/operations/public-consumer.md.

Consumer commands enroll separately from Owner management. login opens the
browser for the Access Group's Enrollment Password and explicit consent; bots
also need this initial operator approval. --no-browser prints the browser URL.
Each profile has one exact resource and Client Authorization. Consumer storage
defaults to ~/.patchbay-consumers (override --consumer-dir on any command),
separate from ~/.patchbay-cli. Only --dev-consumer-oauth permits loopback HTTP;
HTTPS keeps ordinary certificate verification and refuses redirects.
call reads {connectionId,toolId,definitionFingerprint,arguments} from bounded
stdin JSON. Tool arguments and tokens never belong in argv. Search/describe
and call return readable content, or the public MCP result with --json.
Restarts and serialized rotating refresh continue without another login while
authority remains valid. No invocation is automatically retried and no tool
command opens consent. On possible execution, check provider state before
repeating. status shows safe local metadata. logout revokes the authorization
and erases locally; an outage reports unconfirmed remote revocation. After a
crashed process, inspect its private .PROFILE.lock file before removing that
lock; an uncertain refresh requires consumer logout/login, never token replay.
`)

    return
  }

  if (command === 'service') {
    await serviceCommand(args)

    return
  }

  if (command === 'backup') {
    await backupCommand(args)

    return
  }

  if (command === 'slack') {
    await slackCommand(args)

    return
  }

  if (command === 'activity') {
    await activityCommand(args)

    return
  }

  if (command === 'consumer') {
    await consumerCommand(args)

    return
  }

  if (command === 'tool-policy') {
    await toolPolicyCommand(args)

    return
  }

  if (command === 'oauth-client') {
    await oauthClientCommand(args)

    return
  }

  if (command === 'credential') {
    await credentialCommand(args)

    return
  }

  if (command === 'access-group') {
    await accessGroupCommand(args)

    return
  }

  if (command === 'auth') {
    await authCommand(args)

    return
  }

  if (command === 'catalog') {
    await catalogCommand(args)

    return
  }

  if (command === 'connection') {
    await connectionCommand(args)

    return
  }

  if (command === 'operator') {
    await operatorCommand(args)

    return
  }

  if (command === 'owner') {
    await ownerCommand(args)

    return
  }

  if (command === 'serve') {
    const entry = fileURLToPath(new URL('../../server/dist/runtime/start.js', import.meta.url))
    const child = spawn(process.execPath, [entry, ...args], {
      stdio: 'inherit',
    })

    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      process.once(signal, () => {
        child.kill(signal)
      })
    }

    const [code] = await once(child, 'exit')
    process.exitCode = typeof code === 'number' ? code : 1

    return
  }

  if (command === 'status') {
    const { values } = parseArgs({
      args,
      options: { url: { type: 'string' }, json: { type: 'boolean' } },
    })
    const [error, status] = await tryCatch(async () => {
      const response = await fetch(
        new URL('/api/installation/status', values.url ?? `http://localhost:${defaultServerPort}`),
        { signal: AbortSignal.timeout(5_000) },
      )

      if (!response.ok) {
        throw new Error('Status request failed')
      }

      const body: unknown = await response.json()

      return installationStatusSchema.parse(body)
    })

    if (error) {
      throw new OperationError(
        'STATUS_UNAVAILABLE',
        'Could not read installation status. Start the server and check --url, network reachability, and the server version.',
      )
    }

    const setupLabel = status.mode === 'collaborative' ? 'Installation Operator' : 'Owner'
    const setupLine =
      status.setup === 'not-applicable' ? '' : `${setupLabel} setup ${status.setup}\n`
    process.stdout.write(
      values.json
        ? `${JSON.stringify(status)}\n`
        : `Ready\n${setupLine}Installation: ${status.installationId}\nCreated: ${status.createdAt}\n`,
    )

    return
  }

  throw new OperationError(
    'COMMAND_INVALID',
    'Run patchbay --help for serving, status, operator setup, Owner access, auth profiles, credentials, Connection and Access Group commands.',
  )
}

const [error] = await tryCatch(main)
if (error) {
  const failure = isOperationError(error)
    ? error
    : new OperationError(
        'COMMAND_FAILED',
        'Patchbay could not complete the command. Check that the server is running and the options are valid.',
      )
  process.stderr.write(
    `${JSON.stringify({ error: { code: failure.code, message: failure.message } })}\n`,
  )
  process.exitCode = 1
}
