# Run a durable Docker installation

The Debian Bookworm/glibc image contains Node 24.21.0 and the complete versioned Patchbay release. It runs the same foreground `patchbay serve` used locally, as UID/GID 1000 (`node`). Supported image targets are `linux/arm64` and `linux/amd64`. Build separately on each target or use Buildx with working emulation; native SQLite is installed inside the target stage. The pinned better-sqlite3 13.0.3 selects its bundled glibc/architecture Node-API addon; build tools remain available for its supported source fallback. Local tags below do not imply a published registry image.

From this repository, with Docker Engine, Buildx and Compose available:

```sh
docker buildx build --platform linux/arm64 --load --tag patchbay:0.1.0 .
# For an amd64 host, select --platform linux/amd64 instead.
docker compose config
docker compose up --detach --wait
```

The advertised origin defaults to `http://localhost:3000`; set `PATCHBAY_ORIGIN` for the stable consumer OAuth address when needed. Owner access follows the visited hostname and needs no host allowlist. The default published listener is `127.0.0.1:3000`; `PATCHBAY_PUBLISH_HOST` and `PATCHBAY_PUBLISH_PORT` change the host listener. `PATCHBAY_IMAGE` selects an already built versioned tag. Compose build uses the local Dockerfile; `docker compose up --no-build` avoids rebuilding a selected image. Compose runs one application with one named `installation` volume and a readiness check at `/health/ready`.

The HTTP example supports installation status and Owner management. MCP consumer enrollment requires an HTTPS advertised origin, including local Docker use, as specified by the [consumer OAuth contract](../design/consumer-oauth-contract.md). Configure your own trusted HTTPS reverse proxy and canonical HTTPS origin. Preserve the external Host and Origin, overwrite `X-Forwarded-Proto: https`, forward cookies and authorization headers, and keep the backend private. The [Owner origin rules](../design/owner-access-contract.md#origin-proxy-and-browser-request-boundaries) define request validation. For a proxy in the same Compose network, route to `patchbay:3000`; for a host proxy, use the published loopback port. Public ingress, certificates, DNS and tailnet access belong to the operator. Do not scale the service or attach the same state to another active replica.

Create the Owner while the service is stopped. The password travels through stdin, with terminal echo disabled by the interactive command:

```sh
docker compose stop patchbay
docker compose run --rm --no-deps patchbay owner setup --data-dir /var/lib/patchbay
docker compose up --detach --no-build --wait
```

Open the chosen installation address at `/login`. The stopped command supports `--identifier owner@example.test --password-stdin` for an operator-controlled stdin source. Never put passwords, provider secrets or Management Credentials in arguments, Docker build arguments, Compose environment files or logs. Browser bootstrap and recovery use the same stopped CLI and mounted volume; use `owner bootstrap --data-dir /var/lib/patchbay --output /var/lib/patchbay/setup-code` to write a new private file, then retrieve it through a private operator channel before browser setup. Startup never restores a backup, resets authority or creates an Owner automatically.

The volume retains the entire mode-0700 `/var/lib/patchbay` directory: SQLite, matching installation key, authenticated publication state and lock/sidecar files. Application-created state files are mode 0600. Docker's initial empty named-volume propagation supplies the correct private ownership from the image. Retain the complete volume and use the [encrypted backup and restore procedure](../../README.md#encrypted-installation-export); copying only SQLite loses credential recovery. Separate CLI profiles are stored on the client, outside the installation volume.

```sh
docker compose restart patchbay
docker compose up --detach --no-build --force-recreate --wait
```

Both commands reuse the volume and preserve installation/Connection IDs and valid credentials. `docker compose down` removes containers/network while retaining the volume. **`docker compose down --volumes` destroys installation state.** Before upgrades, export a complete encrypted backup; select the intended versioned image and replace the container with the same volume. Migrations are forward only. Reverting an image is not a supported database downgrade.

The image initializes no host paths and changes no existing mount permissions. A bind mount or a platform supplying an empty root-owned volume must be prepared explicitly: the selected directory must be owned by UID/GID 1000, mode 0700, on local durable storage supporting SQLite locks. Files must be private and owned by that account. Do not fix failures using `0777`, a privileged container or a root application process. Choose only the intended new installation directory; never recursively change unrelated host data. Symlinks/insecure existing state fail with safe repair guidance. Cloud volume provisioning is a separate deployment check.

Image defaults can be overridden with the existing `PATCHBAY_HOST`, `PATCHBAY_PORT`, `PATCHBAY_DATA_DIR` and `PATCHBAY_ORIGIN`, or foreground flags. If changing the internal port, update the mapping/readiness URL together. Keep the full release tree together; the launcher resolves its server, dashboard and migrations from its installed location. The exec entry point forwards SIGTERM to the normal CLI/server lifecycle; Compose allows ten seconds around the server's five-second request drain.

To run the opt-in public Docker smoke journey after building a selected target, use a prepared checkout with the pinned Node/pnpm dependencies and Playwright Chromium installed. Run `pnpm build` on that host first so its CLI and shared helpers are available:

```sh
PATCHBAY_DOCKER_IMAGE=patchbay:0.1.0 PATCHBAY_DOCKER_PLATFORM=linux/arm64 \
  pnpm --filter @patchbay/cli exec playwright test tests/docker.spec.ts
```

Run it for each target with an explicit image tag/platform. It creates and removes only uniquely named test containers, networks and volumes. The ordinary host suite skips this environment-specific journey when no image/platform is selected. The [T25 delivery record](../design/t25-delivery.md) records actual image IDs, platforms, execution conditions and persistence evidence; real providers/clients and cloud hosting retain their own acceptance checks.

The repository also includes a source/image-bound receipt driver: `node scripts/verify-docker-image.mjs IMAGE linux/amd64 NEW_EVIDENCE_DIR` (or `linux/arm64`). It records the loaded image, native Node/SQLite/glibc execution and exact public Compose case, with source hashes before/after. The pinned GitHub workflow runs native Ubuntu x64 only for its named verification branch or manual dispatch after it is available on the default branch. It uploads private, seven-day image/log artifacts and publishes no registry image.
