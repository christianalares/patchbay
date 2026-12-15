# Install Patchbay with Docker

Run the Patchbay dashboard, MCP endpoint and PostgreSQL on your own machine. Docker Compose keeps the database private and publishes two loopback ports for your HTTPS proxy.

For guided setup, start with the [home server guide](docker-home.md) or the [VPS guide](docker-vps.md). Use this reference to configure Docker manually or to operate an existing installation.

## Before you start

- Install [Docker with Compose](https://docs.docker.com/compose/install/), Git and OpenSSL on a machine that can run Linux containers on amd64 or arm64.
- Choose your HTTPS setup. Use the [home server guide](docker-home.md) for private access with Tailscale or the [VPS guide](docker-vps.md) for a public domain. Both guides give you the dashboard and MCP origins to use below. Clients need to reach the MCP endpoint from wherever they run.
- Have a GitHub account available to create an OAuth App for dashboard sign-in and confirm the Installation Operator.

## Build and configure Compose

Run these commands on the Docker host. The Compose file builds Patchbay from the checkout for the host's Linux architecture.

```sh
git clone https://github.com/christianalares/patchbay.git
cd patchbay
```

Generate a private `.env` for a fresh installation. This block refuses to overwrite an existing file. If you already have an installation, keep its existing Compose project, database password and `AUTH_SECRET`.

```sh
(umask 077
 set -eC
 postgres_password=$(openssl rand -hex 32)
 app_secret=$(openssl rand -hex 32)
 printf 'COMPOSE_PROJECT_NAME=patchbay\nPATCHBAY_POSTGRES_PASSWORD=%s\nAUTH_SECRET=%s\n' \
   "$postgres_password" "$app_secret" > .env)
```

Use a unique `COMPOSE_PROJECT_NAME` if you run multiple installations on one Docker host. Add the exact origins from your [HTTPS setup](#before-you-start) to `.env`. Include a non-default HTTPS port if you use one. Omit any path or trailing slash.

```dotenv
PATCHBAY_ORIGIN=https://app.example.com
PATCHBAY_MCP_ORIGIN=https://mcp.example.com
```

## Configure GitHub sign-in

Create a [GitHub OAuth App](https://github.com/settings/applications/new). Use the dashboard origin as the homepage URL. The authorization callback is the dashboard origin followed by `/api/auth/callback/github`, for example `https://app.example.com/api/auth/callback/github`.

Generate a client secret on the GitHub OAuth App page. Add `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` to the private `.env` file. Omit `ALLOW_SIGNUP` and `SIGNUPS_ENABLED` to use the self-hosted claim flow.

## Claim the installation

From the checkout, run this block in an interactive terminal. It builds the image, waits for PostgreSQL, issues a private setup code and starts Patchbay. For a first install, Patchbay starts after the code is issued.

```sh
docker compose config --quiet &&
  docker compose build patchbay &&
  docker compose up --detach --wait postgres &&
  docker compose run --rm --no-deps patchbay operator setup &&
  docker compose up --detach --no-build --wait patchbay
```

Open `/setup` on your dashboard origin. Enter the private setup code printed in the terminal, sign in with GitHub and confirm the Installation Operator. After setup, use `/login` for ordinary sign-in. Keep the setup code out of shared terminal transcripts or agent chats.

If the code expires before you claim the installation, stop only Patchbay with `docker compose stop patchbay`, leave PostgreSQL running, then repeat the last two commands to issue a fresh code and start Patchbay.

For a guided VPS install with bundled Caddy, run `docker compose up --detach --no-build --wait` without selecting a service. This starts the proxy as well as Patchbay.

## Connect your first Client

1. In the dashboard, select **Add Connection** and configure an app or a remote MCP server. Choose a Connection with a read-only tool you can use to test the setup.
2. Open **Clients** and copy the MCP URL displayed there. Set up that URL in an MCP Client that supports remote HTTP and OAuth.
3. Finish OAuth in your browser and grant the chosen read-only tool. Ask the Client to use that tool and check the result.

## Troubleshoot setup

```sh
docker compose ps
docker compose logs --tail=80 patchbay postgres
```

- **The dashboard is unreachable.** Check service health, then open `/health/ready` on the dashboard HTTPS origin. Confirm that the proxy routes to the dashboard's loopback port and preserves `Host`, including any non-default HTTPS port.
- **GitHub sign-in fails.** Compare the registered callback against `PATCHBAY_ORIGIN` plus `/api/auth/callback/github`. After editing `.env`, apply it with `docker compose up --detach --no-build --wait patchbay`.
- **The Client cannot connect.** Check reachability from the Client's runtime and use the exact URL under **Clients**, including `/mcp`. Open `/.well-known/oauth-protected-resource/mcp` on the MCP origin. Its `resource` should be the Client URL and `authorization_servers` should list the dashboard origin plus `/oauth`. Check that the Client's OAuth redirect meets the [Client callback rules](../design/collaborative-pilot-contract.md#human-mcp-client-callbacks).
- **A service port is in use.** Set `PATCHBAY_PUBLISH_PORT` or `PATCHBAY_MCP_PUBLISH_PORT` in `.env` and update the corresponding proxy target. The internal ports stay at 7331 and 4000.

## Proxy requirements

Forward the dashboard origin to `http://127.0.0.1:7331` and the MCP origin to `http://127.0.0.1:4000` by default. Preserve `Host`, `Origin`, cookies and authorization headers. Set `X-Forwarded-Proto: https` and keep MCP event streams unbuffered. The dashboard origin serves browser sign-in, consent and OAuth issuer metadata. The MCP origin serves `/mcp` and protected resource discovery.

## Retain the database and application secret

Retain the PostgreSQL 18 `database` volume and keep a private copy of `AUTH_SECRET`. Every process serving that database must use the same secret. When upgrading an existing deployment, use its [original key](../adr/0035-share-postgres-configuration-across-app-processes.md). The Compose `installation` volume provides a private place for CLI output, exports and recovery files.

```sh
docker compose restart patchbay
docker compose up --detach --no-build --force-recreate --wait
```

Both commands retain the matched volumes. `docker compose down` retains the volumes. **`docker compose down --volumes` removes both volumes and destroys the installation.** Use the same project and volumes on every restart. Keep `.env` and Docker access private. The bundled database password applies when the database volume is empty. To rotate it on an existing cluster, change the database role password while Patchbay is stopped, update `.env`, and recreate Patchbay.

## Upgrade Patchbay

With your installation running, open a terminal in its checkout and run this command when you want an update.

```sh
bash scripts/self-host.sh upgrade
```

The updater fetches the latest revision on `main` and builds it while Patchbay is running. It asks for a backup passphrase, briefly stops Patchbay to export an encrypted backup into `.patchbay-backups/`, then starts the new version with the existing PostgreSQL database and secrets. Keep the backup and passphrase separately. Preview installs can select the staging branch with `bash scripts/self-host.sh upgrade staging`.

For a manual upgrade or an older checkout, take a [stopped backup](#back-up-and-restore), select the desired source revision, rebuild with `docker compose build patchbay` and start it with `docker compose up --detach --no-build --wait`. Patchbay applies forward migrations at startup. Use the backup and recovery procedure if an update fails after migrations. PostgreSQL major-version upgrades require their own procedure.

## Back up and restore

Use the [PostgreSQL recovery contract](../design/backup-restore-contract.md#postgresql-backup-and-recovery) for stopped export, restore, and the authority and review steps that follow. Stop Patchbay and leave PostgreSQL running. Export with the matching database and application secret. Choose the backup passphrase at the CLI prompt or supply it through the documented private file or stdin input.

```sh
docker compose stop patchbay
docker compose run --rm --no-deps patchbay backup export \
  --output /var/lib/patchbay/installation.pby
```

Copy the encrypted archive out of the installation volume before restarting or replacing volumes. The copy command works with the stopped Patchbay container. Move the archive from the temporary directory to separately retained private storage, and keep the passphrase separately. Choose a new output filename for later exports.

```sh
backup_dir=$(mktemp -d)
docker compose cp patchbay:/var/lib/patchbay/installation.pby "$backup_dir/"
```

For a recovery rehearsal, keep the source stopped and retain both original volumes. Create an empty target database and a fresh application volume. For example, create the empty database in the bundled PostgreSQL service:

```sh
docker compose exec -T postgres createdb --username patchbay patchbay_recovered
```

Use a local recovery override to select the new matched pair. The restore directory inside the fresh volume must be absent, so the CLI can publish it under the private parent.

```yaml
services:
  patchbay:
    environment:
      DATABASE_URL: postgresql://patchbay:${PATCHBAY_POSTGRES_PASSWORD}@postgres:5432/patchbay_recovered
    volumes:
      - restoration:/var/lib/patchbay
volumes:
  restoration:
```

Set `SOURCE_VOLUME` to the name of the original `installation` volume. With the source archive still in that volume, mount it read-only for the restore command:

```sh
docker compose -f compose.yaml -f recovery.yaml run --rm --no-deps \
  --volume "$SOURCE_VOLUME:/archive:ro" patchbay backup restore \
  --input /archive/installation.pby --data-dir /var/lib/patchbay/restored \
  --origin "$DASHBOARD_ORIGIN"
```

Set `DASHBOARD_ORIGIN` in your shell to the advertised dashboard origin before running this command. Use the recovery override for stopped `operator setup` and `backup review-workspace`. Start the restored installation with the same override. Claim it with the new proof, acknowledge each Shared Workspace's archived policy, confirm and test each restored Connection, and register and authorize fresh clients. Keep the source pair stopped while validating the restored pair. Keep the override in every command that selects the restored installation.

## Use the image with external PostgreSQL

Run one image instance with a direct or session-affine connection to a dedicated, pre-created database. The database role must own or have the privileges needed to create and migrate the application's schemas and tables. Keep the database private and allow the application to reach it over the provider's private network and certificate-verified TLS configuration. Use a [node-postgres connection URL](https://node-postgres.com/features/ssl#usage-with-connectionstring) with URI-escaped credentials and the correct provider CA where needed. Use `sslmode=verify-full` for managed TLS connections. Patchbay holds a session advisory lock, so transaction pooling is incompatible.

Supply these settings through your platform's private configuration.

- `DATABASE_URL` is the dedicated PostgreSQL connection URL.
- `AUTH_SECRET` is the stable application secret shared by processes using this database.
- `PATCHBAY_ORIGIN` and `PATCHBAY_MCP_ORIGIN` are your HTTPS dashboard and MCP origins.
- `PATCHBAY_PORT` and `PATCHBAY_MCP_PORT` are the internal dashboard and MCP ports, for example 7331 and 4000.
- `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` come from the GitHub OAuth App for the dashboard origin.

Follow the [proxy requirements](#proxy-requirements). Mount a private volume when retaining CLI output. Configure the supervisor's readiness probe to connect to the internal dashboard port and send the advertised dashboard Host. With the environment settings above, the image includes `node /opt/patchbay/healthcheck.mjs` for that probe. If supplying listener or origin CLI flags, configure the probe for the same effective values. The example uses the Compose build's default image tag and a private env file.

```sh
docker volume create patchbay-installation
docker run --detach --name patchbay --restart unless-stopped \
  --env-file /path/to/private/patchbay.env \
  --volume patchbay-installation:/var/lib/patchbay \
  --publish 127.0.0.1:7331:7331 --publish 127.0.0.1:4000:4000 \
  --security-opt no-new-privileges:true --cap-drop ALL patchbay:0.1.0
```

Use the same image, database network/configuration and volume for stopped one-shot CLI commands. For example, stop the service and run a disposable container with the same `--env-file` and `--volume` options and append `operator setup --output /var/lib/patchbay/setup-code` after the image tag. Restore uses a separate empty database and a fresh private directory as in Compose. Use the platform's network settings for both the service and stopped CLI containers.

## Verify a built image locally

With the pinned workspace dependencies and Playwright Chromium installed, run `pnpm build` for the host test harness, then verify the loaded image:

```sh
node scripts/verify-docker-image.mjs patchbay:0.1.0 linux/arm64 /tmp/new-patchbay-evidence
```

The driver records source hashes and image identity. It checks Compose restart
and replacement, stopped backup and restore, and the same image on an
independently managed disposable PostgreSQL service. Select `linux/amd64` for
a native x64 image. The Docker smoke workflow exercises those paths on a native
Ubuntu x64 runner.
