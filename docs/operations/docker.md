# Run Patchbay with PostgreSQL

Use the same Patchbay image with the bundled database on a home machine or VPS, or with a separately managed PostgreSQL service. The image runs `patchbay serve` as UID/GID 1000 and ships the dashboard, CLI and both sets of migrations. Build for the target Linux architecture. The release supports `linux/arm64` and `linux/amd64`.

For Patchbay's hosted environments, see the [Railway infrastructure and deployment guide](../../.railway/README.md).

## Build and configure Compose

```sh
docker buildx build --platform linux/arm64 --load --tag patchbay:0.1.0 .
# Select linux/amd64 for an amd64 host.
```

Compose uses the selected versioned tag from `PATCHBAY_IMAGE` (default `patchbay:0.1.0`). Create a private `.env` in the Compose directory. Generate the bundled database password once and use the 64-character hex value as-is. Compose uses that value both for database initialization and in the database URL.

```sh
(umask 077
 set -C
 printf 'PATCHBAY_POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 32)" > .env)
```

Set the two advertised HTTPS origins in that file. Use the actual hostnames and ports of your reverse proxy, without a path or trailing slash.

```dotenv
PATCHBAY_ORIGIN=https://app.example.com
PATCHBAY_MCP_ORIGIN=https://mcp.example.com
```

Choose a stable Compose project name. The two host listeners publish on `127.0.0.1` only. The defaults are port 7331 for the dashboard and 4000 for human MCP, overridable with `PATCHBAY_PUBLISH_PORT` and `PATCHBAY_MCP_PUBLISH_PORT`. The image listens on ports 7331 and 4000 inside the container. PostgreSQL listens on the private storage network and publishes no host port. Compose waits for PostgreSQL's TCP listener and probes `/health/ready` on the internal dashboard socket with the canonical advertised Host.

Use your HTTPS proxy to forward the dashboard origin to `http://127.0.0.1:7331` and the MCP origin to `http://127.0.0.1:4000`, substituting your chosen host ports. Preserve the original `Host` including a non-default port, `Origin`, cookies and authorization headers. Set `X-Forwarded-Proto: https` and keep MCP event streams unbuffered. The dashboard origin serves the browser sign-in, consent and OAuth issuer. Clients use `https://mcp.example.com/mcp` and discover the dashboard issuer from protected resource metadata.

```sh
docker compose config --quiet
docker compose up --detach --no-build --wait
```

Keep the configuration file and Docker access private. Runtime environment values are accessible to Docker administrators. The bundled database password applies when the database volume is empty. To rotate it on an existing cluster, change the database role password while Patchbay is stopped, update the private configuration, and recreate Patchbay.

## Claim the installation

A fresh server can become ready and show `/setup` before GitHub is configured. Create a GitHub OAuth App with the callback `<dashboard origin>/api/auth/callback/github`. Set `PATCHBAY_GITHUB_CLIENT_ID` and `PATCHBAY_GITHUB_CLIENT_SECRET` in the private `.env`. Stop only Patchbay while issuing the setup proof. PostgreSQL must stay up.

```sh
docker compose stop patchbay
docker compose run --no-deps --name patchbay-setup-proof patchbay operator setup \
  --data-dir /var/lib/patchbay --output /var/lib/patchbay/setup-code
proof_dir=$(mktemp -d)
docker cp patchbay-setup-proof:/var/lib/patchbay/setup-code "$proof_dir/setup-code"
docker rm patchbay-setup-proof
docker compose up --detach --no-build --wait
```

Open `/setup` on the dashboard origin, enter the proof from the private file, sign in with GitHub and confirm the Installation Operator. Remove both private copies of the proof after use. While Patchbay runs, ordinary browser sign-in is at `/login`.

## Optional Tailscale Serve for a home machine

On the machine publishing the loopback ports, enable [HTTPS for Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) and allow the intended devices in your tailnet policy. Check existing listeners first with `tailscale serve status`. Use two free HTTPS ports and keep existing mappings. For example, with ports 443 and 8443 free, the operator can configure:

```sh
tailscale serve --bg --https=443 http://127.0.0.1:7331
tailscale serve --bg --https=8443 http://127.0.0.1:4000
tailscale serve status
```

Copy the exact origins reported by Serve, omitting the default HTTPS port for the dashboard. For a node named `home.example.ts.net`, the dashboard origin is `https://home.example.ts.net`, its GitHub callback is `https://home.example.ts.net/api/auth/callback/github`, and the canonical human MCP resource is `https://home.example.ts.net:8443/mcp`. Set both origins in Compose before issuing the setup proof or enrolling a client. Use a client callback host that meets the [human client callback rules](../design/collaborative-pilot-contract.md#human-mcp-client-callbacks). Access is through Serve and the tailnet policy. See the [Serve CLI reference](https://tailscale.com/docs/reference/tailscale-cli/serve) for configuration and removal. Real second-device sign-in and client verification are tracked in [#89](https://github.com/christianalares/patchbay/issues/89).

## Keep the database and private directory together

Retain the `database` volume mounted at `/var/lib/postgresql` for PostgreSQL 18 and the `installation` volume mounted at `/var/lib/patchbay`. The application directory holds the installation key, authenticated publication record and local lock, even though application rows are in PostgreSQL. Compose declares both mounts. When running the image directly, pass the private application volume explicitly. Empty named volumes inherit the image's private application-directory ownership. If your platform supplies an existing directory or bind mount, prepare that directory as UID/GID 1000 with mode 0700 and retain the private files. Keep one running Patchbay process for each matched database and directory.

```sh
docker compose restart patchbay
docker compose up --detach --no-build --force-recreate --wait
```

Both commands retain the matched volumes. `docker compose down` retains the volumes. **`docker compose down --volumes` removes both volumes and destroys the installation.** Use the same project and volumes on every restart. Upgrade the application with a stopped encrypted export and the intended new image. PostgreSQL major-version upgrades require their own database upgrade procedure. Patchbay migrations run forward on startup.

## Back up and restore

Use the [PostgreSQL recovery contract](../design/backup-restore-contract.md#postgresql-backup-and-recovery) for stopped export, restore, and the authority and review steps that follow. Stop Patchbay and leave PostgreSQL running. Export with the matching database and data directory. Choose the backup passphrase at the CLI prompt or supply it through the documented private file or stdin input.

```sh
docker compose stop patchbay
docker compose run --rm --no-deps patchbay backup export \
  --data-dir /var/lib/patchbay --output /var/lib/patchbay/installation.pby
```

Copy the encrypted archive to separately retained private storage before restarting or replacing volumes. For a recovery rehearsal, keep the source stopped and retain both original volumes. Create an empty target database and a fresh application volume. For example, create the empty database in the bundled PostgreSQL service:

```sh
docker compose exec -T postgres createdb --username patchbay patchbay_recovered
```

Use a local recovery override to select the new matched pair. The restore directory inside the fresh volume must be absent, so the CLI can publish it under the private parent.

```yaml
services:
  patchbay:
    environment:
      PATCHBAY_DATABASE_URL: postgresql://patchbay:${PATCHBAY_POSTGRES_PASSWORD}@postgres:5432/patchbay_recovered
      PATCHBAY_DATA_DIR: /var/lib/patchbay/restored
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

Set `DASHBOARD_ORIGIN` in your shell to the advertised dashboard origin before running this command. Use the recovery override and the restored path for stopped `operator setup` and `backup review-workspace`. Start the restored installation with the same override. Claim it with the new proof, acknowledge each Shared Workspace's archived policy, confirm and test each restored Connection, and register and authorize fresh clients. Keep the source pair stopped while validating the restored pair. Keep the override in every command that selects the restored installation.

## Use the image with external PostgreSQL

Run one image instance with a direct or session-affine connection to a dedicated, pre-created database. The database role must own or have the privileges needed to create and migrate the application's schemas and tables. Keep the database private and allow the application to reach it over the provider's private network and certificate-verified TLS configuration. Use a [node-postgres connection URL](https://node-postgres.com/features/ssl#usage-with-connectionstring) with URI-escaped credentials and the correct provider CA where needed. Use `sslmode=verify-full` for managed TLS connections. Patchbay holds a session advisory lock, so transaction pooling is incompatible.

Supply these application settings through your platform's private configuration:

| Setting | Value |
| --- | --- |
| `PATCHBAY_DATABASE_URL` | The dedicated PostgreSQL connection URL |
| `PATCHBAY_ORIGIN` | `https://app.patchbay.dev` or your dashboard origin |
| `PATCHBAY_MCP_ORIGIN` | `https://mcp.patchbay.dev` or your MCP origin |
| `PATCHBAY_PORT`, `PATCHBAY_MCP_PORT` | Internal dashboard and MCP ports, for example 7331 and 4000 |
| `PATCHBAY_DATA_DIR` | Durable private application directory, by default `/var/lib/patchbay` |
| `PATCHBAY_GITHUB_CLIENT_ID`, `PATCHBAY_GITHUB_CLIENT_SECRET` | The GitHub OAuth App for the dashboard origin |

Pair the private application volume with that database and use the same proxy rules as Compose. Configure the supervisor's readiness probe to connect to the internal dashboard port and send the advertised dashboard Host. When using the environment settings above, the image includes `node /opt/patchbay/healthcheck.mjs` for that probe. If supplying listener or origin CLI flags, configure the probe for the same effective values. With a local container supervisor, select the same release tag and pass the settings via a private env file:

```sh
docker volume create patchbay-installation
docker run --detach --name patchbay --restart unless-stopped \
  --env-file /path/to/private/patchbay.env \
  --volume patchbay-installation:/var/lib/patchbay \
  --publish 127.0.0.1:7331:7331 --publish 127.0.0.1:4000:4000 \
  --security-opt no-new-privileges:true --cap-drop ALL patchbay:0.1.0
```

Use the same image, database network/configuration and volume for stopped one-shot CLI commands. For example, stop the service and run a disposable container with the same `--env-file` and `--volume` options and append `operator setup --data-dir /var/lib/patchbay --output /var/lib/patchbay/setup-code` after the image tag. Restore uses a separate empty database and a fresh private directory as in Compose. Use the platform's network settings for both the service and stopped CLI containers.

## SQLite compatibility

The image still runs existing SQLite installations without a database URL. Keep the entire original directory on its existing volume and use the [Owner and backup commands](../../README.md#encrypted-installation-export). To stay on SQLite with an existing Compose project, use its original Compose file and project name with the new image tag. If you need the original file, retrieve the SQLite Compose configuration from the integration baseline:

```sh
git show 5978f1df228d091d5180d42490790ad7220a5b1f:compose.yaml > /path/to/private/sqlite-compose.yaml
docker compose --project-name EXISTING_PROJECT --env-file /path/to/private/sqlite.env \
  -f /path/to/private/sqlite-compose.yaml up --detach --no-build --wait
```

Keep the original origin and listener settings in `sqlite.env` and set `PATCHBAY_IMAGE` to the new loaded image. To move the installation to PostgreSQL, follow the [SQLite-to-PostgreSQL cutover guide](../design/sqlite-postgres-cutover.md).

## Verify a built image locally

With the pinned workspace dependencies and Playwright Chromium installed, run `pnpm build` for the host test harness, then verify the loaded image:

```sh
node scripts/verify-docker-image.mjs patchbay:0.1.0 linux/arm64 /tmp/new-patchbay-evidence
```

The driver records source hashes, image identity, native Linux Node and SQLite execution, and the public tests for Compose restart/replacement and stopped recovery, the same image on an independently managed disposable PostgreSQL service, and SQLite compatibility. Set `PATCHBAY_DOCKER_SQLITE_BASE_IMAGE` to a loaded earlier SQLite image of the selected platform to seed the SQLite journey before upgrading it to the release under verification. Select `linux/amd64` for the native x64 image. The repository's pinned Docker workflow also runs the journeys on a native Ubuntu x64 runner when dispatched, without publishing a container image.
