# Patchbay on Railway

One Railway project contains `staging` and `production`. Each environment has a site service, one Patchbay service for both dashboard and MCP, a PostgreSQL 18 database, and a retained volume for earlier installations. Both hosted apps connect over Railway's private network. Staging also has a public PostgreSQL endpoint for local development. Production is private. The services run in Amsterdam. The [environment targets](targets.ts) define the public hostnames and distinct storage names.

| Surface | Staging | Production | Container port |
| --- | --- | --- | --- |
| Site | `https://staging.patchbay.dev` | `https://patchbay.dev` | `3000` |
| Dashboard and OAuth | `https://staging.app.patchbay.dev` | `https://app.patchbay.dev` | `7331` |
| Human MCP | `https://staging.mcp.patchbay.dev/mcp` | `https://mcp.patchbay.dev/mcp` | `4000` |

## Develop against staging

Run `pnpm dev` from the repository root with the approved staging developer URL in your private `.env`. The URL uses the `patchbay_dev` role, Railway's public proxy host and port, and `sslmode=verify-full&sslrootcert=../../.railway/staging-postgres-ca.pem`. The server starts in `apps/server`, where that relative path resolves to the [staging CA](staging-postgres-ca.pem). For a SQL client launched elsewhere, point `sslrootcert` at the same file. The hosted app's administrative URL stays in Railway.

The developer role can operate on application data and read the migration journal. Local and hosted servers can run concurrently when they support the same schema. Run branches with pending migrations against a separate PostgreSQL database. Store its settings in a private `.env.dev` and select it with `PATCHBAY_DEV_ENV_FILE=.env.dev pnpm dev`. Use a separate `AUTH_SECRET` for that database.

The staging database requires TLS and SCRAM for the developer login. Its server certificate covers the internal and public hostnames. When replacing the proxy or renewing the certificate, include both names and verify a local connection. If the staging CA rotates, update the public CA certificate in this repository.

## Preview infrastructure changes

Install Railway CLI 5.74 or newer for infrastructure and domain operations. From the repository root, install the pinned workspace dependencies and link to the intended environment. This example targets staging. [Railway CLI installation](https://docs.railway.com/cli/installation)

```sh
pnpm install --frozen-lockfile
railway link --project b0ce7780-46ed-4e0c-8a75-4c7bbc73a735 --environment staging
railway config plan
```

Confirm the environment shown by the plan before applying. To apply the exact reviewed plan, run `railway config plan --out "$PLAN_FILE"` from a commit that includes the configuration, then `railway config apply --plan "$PLAN_FILE"` with the same CLI version. Use a private path outside the repository for `PLAN_FILE`. Re-run `railway config plan` after applying to verify the result.

## Register the hostnames

The Railway IaC planner requires custom domains to exist before it can include them in a plan. After the services exist, the domain command reads the same environment targets as the IaC and creates any missing custom domains with the declared ports. It stops if it finds an existing hostname on the expected service with a different target port.

```sh
pnpm railway:domains staging
```

Use `pnpm railway:domains production` for the production hostnames. Add the CNAME and verification TXT records returned by Railway to the `patchbay.dev` zone in Cloudflare. Use DNS-only records so Railway can serve their TLS certificates. For production's apex, use Cloudflare CNAME flattening. Check verification and certificate status before testing OAuth. [Railway domain configuration](https://docs.railway.com/networking/domains/working-with-domains)

## Prepare authentication

Create a separate GitHub OAuth App per environment using the dashboard origin plus `/api/auth/callback/github`. In each Railway environment, set its app's `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` as shared variables. The Patchbay service references those names through IaC. Set `AUTH_SECRET` in the Patchbay service's private variables before deploying. For an existing installation, use the [original key as AUTH_SECRET](../docs/adr/0035-share-postgres-configuration-across-app-processes.md) and stop the old server for the first cutover.

Keep `ALLOW_SIGNUP=false` for invitation-only registration. Set `PATCHBAY_APP_OWNER_GITHUB_ID` to the numeric ID from `gh api user --jq .id` on each app process and in your local staging environment. The configured owner can sign in to a fresh database and issue account invitations from Profile. Workspace Owners and Admins can invite from a Shared Workspace. Set `ALLOW_SIGNUP=true` to open public registration. Restart after changing these variables. [Hosted account signup](../docs/adr/0036-use-environment-controlled-signup-for-hosted-accounts.md)

To make the shared Slack app available, add `<dashboard-origin>/api/upstream/oauth/callback/slack` to the Slack app's Redirect URLs and set `PATCHBAY_SLACK_CLIENT_ID` in the Patchbay service's variables. Use an app with PKCE and distribution enabled for the Slack workspaces you intend to support. Keep the prior redirect URLs needed by existing Connections. [Slack registration contract](../docs/design/slack-web-api-contract.md#deployment-configured-slack-app)

For hosted Google Connections, register the environment's exact dashboard origin plus `/api/upstream/oauth/callback/google` on a Google Web OAuth client marked for AI-powered agents. Set `PATCHBAY_GOOGLE_CLIENT_ID` and the private `PATCHBAY_GOOGLE_CLIENT_SECRET` on the Patchbay service in that environment. The default enables Calendar. Set `PATCHBAY_GOOGLE_PROVIDERS` only for products whose API, MCP service, and permissions are enabled and suitable for that environment. [Google Workspace setup](https://developers.google.com/workspace/guides/configure-mcp-servers) · [Patchbay Google setup](../docs/design/provider-routes-contract.md#deployment-configured-google-workspace-app)

Set `PATCHBAY_GOOGLE_WRITE_PROVIDERS` to the comma-separated subset of enabled Google Providers whose write scopes are configured and suitable for the environment. The dashboard offers **Read and write** alongside **Read-only** for those Providers. Each new Connection authorizes the chosen mode. Google Contacts only has a read setup. [Google scopes and operations](../docs/design/provider-routes-contract.md#google-read-and-write)

## Site analytics

The `site` service preserves `OPENPANEL_CLIENT_ID` and `OPENPANEL_SECRET` in both environments. Only the public web client ID is a Docker build argument. Rebuild the site after changing it. The [OpenPanel Web SDK](https://openpanel.dev/docs/sdks/web) uses the ID alone. Keep the secret out of the build, browser code and `VITE_` variables.

Tracking runs only on the `patchbay.dev` homepage with an ID configured. Local builds, staging, Do Not Track and Global Privacy Control are excluded. The page URL retains only standard campaign parameters. The referrer is limited to its origin. Session recording is off.

| OpenPanel events | How to read them |
| --- | --- |
| `screen_view`, `section_view`, `scroll_depth` | One view per document, one per visible section and the furthest quarter reached (25, 50, 75, 100 percent). |
| `section_link`, `try_demo`, `link_out` | Group by `destination` and `placement` to compare navigation, docs, self-hosting, app and GitHub links. |
| `receiver_hover`, `cable_hover` | First interaction with the receiver and each cable. No pointer coordinates. |
| `demo_task`, `demo_picker`, `demo_agent`, `demo_replay` | Selected task, client picker state, chosen agent and replays of the chat example. |
| `demo_view`, `demo_step` | Tool calls or results, then the specific Connection and tool inspected for each agent and task. |
| `demo_client`, `demo_permission` | Selected access example and the resulting `enabled` state of each tool for that client. |
| `demo_skill`, `skill_turn`, `skill_sync_replay` | Skill selected from the list, page turns by corner and gesture, and replays of the sync example. |
| `faq_open`, `faq_close` | Group by `question` to compare individual answers. |

## Deploy and verify

Railway builds `site` and `patchbay` from `staging` for staging and from `main` for production. All four services use **Wait for CI**. GitHub Actions runs `Quality` on pushes to both branches, with the full checks on every push to `main`. Apply infrastructure changes through the reviewed plan before merging application changes that depend on them. [GitHub autodeploys](https://docs.railway.com/deployments/github-autodeploys)

Grant the Railway GitHub App access to the private repository before connecting the source. Initial provisioning can start a build when Railway connects it. If the read-back plan still shows `source.checkSuites` changes after creating the services, apply the follow-up plan before relying on the CI gate.

Check that each staging deployment matches a successful `Quality` push run on `staging`. Check the site homepage, `/health/ready` on port `7331`, and protected resource discovery on the MCP hostname. After signing in to staging, authorize a real MCP client, call a test Connection, and repeat the call after redeploying.

When staging upgrades the schema, stop any local servers using the staging database before deployment so the new server can acquire the exclusive lock. Include any new runtime tables and required privileges in [staging-runtime-grants.sql](staging-runtime-grants.sql) as part of the schema change. After the staging deployment applies the migrations, run the grant script from the repository root and verify a local connection using `patchbay_dev`. The developer role keeps read-only access to the migration journal.

```sh
railway ssh --project b0ce7780-46ed-4e0c-8a75-4c7bbc73a735 \
  --environment staging --service postgres-staging -- \
  psql -X -U postgres -d railway -v ON_ERROR_STOP=1 \
  -c "$(cat .railway/staging-runtime-grants.sql)"
```

Promote a verified staging revision through a pull request into `main`. Confirm that both production deployments match the successful `Quality` push run on `main`. Repeat the public probes, GitHub sign-in, and an authenticated MCP call against the production hostnames.
