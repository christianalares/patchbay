# Patchbay

Patchbay gives MCP Clients access to named Connections in Personal and Shared
Workspaces. One server serves the dashboard and MCP endpoint. Hosted and
self-hosted installations use PostgreSQL.

## Self-host Patchbay

Start with the [Docker install guide](docs/operations/docker.md). Choose
[private access on a home server](docs/operations/docker-home.md) or
[public HTTPS on a VPS](docs/operations/docker-vps.md). Both guides use the same
Compose setup and lead to your first MCP tool call.

## Run from source for development

Use Node.js 24.15–24.x, pnpm 12.6.0, and a dedicated PostgreSQL database. The
Compose setup provisions PostgreSQL and starts the same application image used
with a managed database. See [Docker operations](docs/operations/docker.md).

1. Set `DATABASE_URL` to a direct or session-affine PostgreSQL URL and generate
   a stable `AUTH_SECRET` with `openssl rand -hex 32`.
2. Configure a GitHub OAuth App for the dashboard origin. The exact callback
   is `<dashboard origin>/api/auth/callback/github`. Set `GITHUB_CLIENT_ID`
   and `GITHUB_CLIENT_SECRET`.
3. With the database running and Patchbay stopped, issue a private setup code,
   then start the server.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm patchbay operator setup --output /absolute/private/setup-code
pnpm patchbay serve --origin http://localhost:7331 --dev-consumer-oauth
```

Open [localhost:7331/setup](http://localhost:7331/setup), enter the code, sign in
with GitHub, and confirm the Installation Operator. After setup, sign in at
`/login` and use the exact MCP URL shown on **Clients**. `--dev-consumer-oauth`
allows OAuth on loopback HTTP. Use HTTPS with an operator-configured proxy
for remote use.

```sh
pnpm patchbay status --url http://localhost:7331 --json
pnpm patchbay --help
```

## Develop the full stack

Configure `DATABASE_URL` and `AUTH_SECRET`, then run `pnpm dev` from the workspace
root. Open the placeholder site at
`http://localhost:3005` and the dashboard at `http://localhost:3006`. The
human MCP resource is `http://localhost:4005/mcp`. Ctrl-C stops all three.
The dashboard is built before the server starts. Restart the dev command to
pick up dashboard or server changes.

`pnpm dev` loads an optional `.env` from the workspace root. Exported shell
variables take precedence.

To reach the Vite site through a reverse proxy, set
`__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS` in `.env` to the proxy hostname.
Use a hostname without a scheme or port.

Point `DATABASE_URL` at a local PostgreSQL database or the hosted staging database.
Use the same private configuration in each worktree that shares the database.

```dotenv
DATABASE_URL=postgresql://USER:PASSWORD@HOST:PORT/DATABASE
AUTH_SECRET=<shared application secret>
GITHUB_CLIENT_ID=<development GitHub OAuth app ID>
GITHUB_CLIENT_SECRET=<development GitHub OAuth app secret>
ALLOW_SIGNUP=false
PATCHBAY_APP_OWNER_GITHUB_ID=<your numeric GitHub account ID>
```

Use a direct or session-affine database URL reachable from the developer
machine. All processes using that database need the same `AUTH_SECRET`. For
a new database, generate it once with `openssl rand -hex 32`. To adopt an
existing installation, follow the [key migration instructions](docs/adr/0035-share-postgres-configuration-across-app-processes.md).
Dashboard and MCP listeners still run locally. Register the local dashboard's
`/api/auth/callback/github` with its GitHub OAuth App.

Run `gh api user --jq .id` while signed in to GitHub to find your account ID.
Configure that ID on each server process and restart. With `ALLOW_SIGNUP=false`,
the configured app owner can sign in to a fresh installation. Existing accounts
can always sign in with their linked GitHub identity.

In **Profile → Create account invitation**, the App Owner creates and shares
a single-use signup link. In **Shared Workspace → Invite member**, Workspace
Owners and Admins create equivalent links for a role within their authority.
An invited new User receives a Personal Workspace and joins the Shared Workspace
if the link includes membership. A returning User confirms before joining.

Links expire after seven days. Leave the recipient field blank for a shareable
link or enter a verified GitHub email to restrict who can redeem it. View
history under **Account invitations** in Profile or **Invitations** in a
Shared Workspace. Both tables show when links were used and let you revoke
active links or delete inactive entries.

Set `ALLOW_SIGNUP=true` to open public registration. The previous variable name
`SIGNUPS_ENABLED` is also accepted. [Hosted signup policy](docs/adr/0036-use-environment-controlled-signup-for-hosted-accounts.md)

For self-hosted operator onboarding, omit both signup variables and follow the
[installation claim instructions](docs/operations/docker.md#claim-the-installation).
Use a client callback
hostname different from the dashboard hostname, such as a `localhost`
callback with `PATCHBAY_ORIGIN=http://127.0.0.1:3006`.

The listeners default to loopback. For a reverse proxy, set
`PATCHBAY_ORIGIN` and `PATCHBAY_MCP_ORIGIN` to the advertised dashboard and
human MCP HTTPS origins. Forward each Host to its own port and set
`X-Forwarded-Proto: https` on dashboard requests. Set `PATCHBAY_DEV_SITE_PORT`,
`PATCHBAY_PORT`, or `PATCHBAY_MCP_PORT` to change the local ports. See the
[development topology](docs/design/development-topology.md) and the
[human client callback rules](docs/design/collaborative-pilot-contract.md#human-mcp-client-callbacks).

Run `PATCHBAY_TEST_POSTGRES_BIN=/path/to/postgres/bin pnpm test:dev` for the
root-command and OAuth proxy journeys against temporary PostgreSQL databases.

## Remote MCP Connections

Choose **Add Connection → Add MCP server**, select a Workspace, enter the
endpoint, and choose no authentication, a bearer token, an HTTP header, or
**Sign in with OAuth**. For a bundled provider, choose its app in **Add Connection**.
Refresh tools to inspect observed definitions before granting access.

For custom OAuth, select **Save Connection** and review the addresses and
permissions on **Authentication**. **Sign in with provider** registers Patchbay
automatically. After sign-in, choose **Confirm Connection**. The server must
publish OAuth metadata for the exact public HTTPS endpoint and support dynamic
registration of public clients with S256 PKCE.

To switch an existing MCP Connection, choose **Settings → Sign in with OAuth**.
Saving replaces the old credential. Sign in and confirm the Connection to
restore access. Changing the endpoint or protocol requires fresh authorization.

### Prepare authentication

Select the Connection's **Authentication** page to replace a static credential
or reconnect an OAuth provider. Shared Workspace Owners and Admins
manage member grants. Each Client Authorization has its own Connection Grants
and follows current Workspace membership and Connection availability. Authorize,
edit, and revoke Clients from **Clients**.

## OpenAPI Connections

Bundled OpenAPI Connections use the installed Provider Definition, such as
Trigger.dev or Vercel. Choose a provider in **Add Connection**, confirm its
prerequisites, and supply the provider credential. See the [provider routes
contract](docs/design/provider-routes-contract.md) for supported setups.

### OAuth app guidance and agent prompts

Follow the selected bundled provider's setup instructions. GitHub sign-in is
separate from provider OAuth and uses the dashboard's GitHub OAuth App. See the
[provider routes contract](docs/design/provider-routes-contract.md) for
provider-specific authorization and callback requirements.

## Encrypted installation export

Stop all Patchbay processes using the database. Leave PostgreSQL running with
the same `DATABASE_URL` and `AUTH_SECRET` available to the CLI. Choose a new
file in a private directory and keep the backup passphrase separately.

```sh
pnpm patchbay backup export --output /absolute/private/installation.pby
```

Restore to a separate empty PostgreSQL database with the original
`AUTH_SECRET`. Select a new absolute directory under a private parent for the
recovery report and key material. Follow the [PostgreSQL recovery
contract](docs/design/backup-restore-contract.md#postgresql-backup-and-recovery)
for restore, Shared Workspace review, provider reconnect, and fresh OAuth
approval for Clients.

## Verify and assemble

```sh
pnpm exec playwright install chromium
pnpm quality
PATCHBAY_TEST_POSTGRES_BIN=/path/to/postgres/bin pnpm test
pnpm release
```

The test suite uses disposable PostgreSQL databases. Set
`PATCHBAY_TEST_POSTGRES_BIN` for `pnpm test:dev`, `pnpm test:smoke`, and
`pnpm test:build-cache`. Test a loaded container image with the
[Docker verification instructions](docs/operations/docker.md#verify-a-built-image-locally).

`pnpm release` assembles a versioned release directory and archive with the
CLI, server, dashboard, PostgreSQL migrations, and production dependencies.
Use `bin/patchbay` from the extracted directory.

## Planning and conventions

See [AGENTS.md](AGENTS.md), the [domain glossary](CONTEXT.md), the
[installation contract](docs/design/installation-contract.md), and
[ADR 0039](docs/adr/0039-retire-sqlite.md).
