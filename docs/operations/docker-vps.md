# VPS setup

Run Patchbay with public HTTPS on a Linux server with [Docker Compose](https://docs.docker.com/compose/install/), Git and OpenSSL. This lets cloud-based MCP Clients reach your installation.

## Point your domains at the server

Point two DNS records at the server, for example `app.example.com` and `mcp.example.com`. If the server can give Patchbay ports 80 and 443, choose bundled Caddy for automatic HTTPS. If you already run an HTTPS proxy, choose that option in the installer and follow the [proxy requirements](docker.md#proxy-requirements).

## Run setup

Paste this into an interactive terminal on the Docker host. The installer asks for your two HTTPS addresses, gives you the exact GitHub OAuth callback to register, and starts Patchbay and PostgreSQL. It prints a private setup code and the dashboard URL.

```sh
git clone https://github.com/christianalares/patchbay.git patchbay &&
  bash patchbay/scripts/self-host.sh vps
```

Open the printed `/setup` URL, enter the code and sign in with GitHub to claim the installation. Then [connect your first Client](docker.md#connect-your-first-client). To resume an interrupted setup from the checkout, run `bash scripts/self-host.sh vps`.

For future releases, [upgrade Patchbay](docker.md#upgrade-patchbay) from the same checkout.

If you chose bundled Caddy and the certificate is still pending, confirm that both DNS records and inbound TCP ports 80 and 443 reach the server. In the checkout, run `docker compose logs caddy` to see certificate provisioning progress.
