# Patchbay on Railway

One Railway project contains `staging` and `production`. Each environment has a site service, one Patchbay service for both dashboard and MCP, a PostgreSQL 18 database, and a retained volume for earlier installations. Both hosted apps connect over Railway's private network. Staging also has a public PostgreSQL endpoint for local development. Production is private. The services run in Amsterdam. The [environment targets](targets.ts) define the public hostnames and distinct storage names.

| Surface | Staging | Production | Container port |
| --- | --- | --- | --- |
| Site | `https://staging.patchbay.dev` | `https://patchbay.dev` | `3000` |
| Dashboard and OAuth | `https://staging.app.patchbay.dev` | `https://app.patchbay.dev` | `7331` |
| Human MCP | `https://staging.mcp.patchbay.dev/mcp` | `https://mcp.patchbay.dev/mcp` | `4000` |

## Develop against staging

Run `pnpm dev` from the repository root with the approved staging developer URL in your private `.env`. The URL uses the `patchbay_dev` role, Railway's public proxy host and port, and `sslmode=verify-full&sslrootcert=../../.railway/staging-postgres-ca.pem`. The server starts in `apps/server`, where that relative path resolves to the [staging CA](staging-postgres-ca.pem). For a SQL client launched elsewhere, point `sslrootcert` at the same file. The hosted app's administrative URL stays in Railway.

The developer role can operate on application data and read the migration journal. Run schema migrations with the deployment role and grant the developer role access to any new runtime tables. The staging database requires TLS and SCRAM for this login. Its server certificate covers the internal and public hostnames. When replacing the proxy or renewing the certificate, include both names and verify a local connection. If the staging CA rotates, update the public CA certificate in this repository.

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

Add the CNAME and verification TXT records returned by Railway to the `patchbay.dev` zone in Cloudflare. Use DNS-only records for the staging dashboard and MCP hostnames so Railway can serve their TLS certificates. For production's apex, use Cloudflare CNAME flattening. Check verification and certificate status before testing OAuth. [Railway domain configuration](https://docs.railway.com/networking/domains/working-with-domains)

## Deploy and verify staging

Railway builds `site` and `patchbay` from `christianalares/patchbay` on `v2`. Both staging services use **Wait for CI** and deploy after GitHub Actions checks complete on the pushed commit. Apply infrastructure changes through the reviewed plan before merging application changes that depend on them. Production releases are manual.

Initial provisioning can start the first build when Railway connects the source. If the read-back plan still shows `source.checkSuites` changes after creating the services, apply that follow-up plan and verify the setting on both services before accepting a staging build as evidence of CI gating.

Grant the Railway GitHub App access to the private repository before applying the staging plan. Check the commit SHA in each Railway deployment against the successful `Quality` push run on `v2`. [GitHub autodeploys](https://docs.railway.com/deployments/github-autodeploys)

Create a separate GitHub OAuth App per environment using the dashboard origin plus `/api/auth/callback/github`. Set `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `AUTH_SECRET` in the environment's private service variables before deploying. For an existing installation, use the [original key as AUTH_SECRET](../docs/adr/0035-share-postgres-configuration-across-app-processes.md) and stop the old server for the first cutover.

Set `ALLOW_SIGNUP=true` to admit new GitHub users or `false` for existing users and invited recipients. For a fresh database, invite your own verified primary GitHub email in the running Patchbay container with `/opt/patchbay/bin/patchbay operator invite --email ADDRESS`. Set it in the local `.env` when developing against staging. Railway defaults to `false`. Restart the app after changing the value. Hosted users go directly to Connections after GitHub sign-in. [Hosted account signup](../docs/adr/0036-use-environment-controlled-signup-for-hosted-accounts.md)

Check Railway's `/health/ready` probe on port `7331`, the site homepage, and protected resource discovery on the MCP hostname. After signing in to staging, authorize a real MCP client, call a test Connection, and repeat the call after redeploying. Bring up production after staging passes and use the validated release.
