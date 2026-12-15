# VPS setup

Run Patchbay on a Linux server with a public domain. Use this guide when browsers or MCP Clients need a public HTTPS route to Patchbay, including Clients that connect from a cloud service. The dashboard handles sign-in and consent, and the MCP endpoint requires an authorized Client to call tools.

## Point your domains at the server

Create DNS records for two hostnames, such as `app.example.com` and `mcp.example.com`, pointing to the server's public address. Allow inbound TCP ports 80 and 443 for the HTTPS proxy. Patchbay's Compose ports listen on loopback and PostgreSQL stays on the private Docker network.

## Configure HTTPS

For a server without an existing HTTPS proxy, [install Caddy](https://caddyserver.com/docs/install) on the host. Add these site blocks to its `Caddyfile`, replacing both example hostnames. Caddy uses your public hostnames to obtain and renew TLS certificates.

```caddyfile
app.example.com {
	reverse_proxy 127.0.0.1:7331
}

mcp.example.com {
	reverse_proxy 127.0.0.1:4000
}
```

Validate and reload Caddy using the instructions for your installation. On a systemd host with the packaged service and its default config path, use the commands below. If you already run an HTTPS proxy, add the two routes following the [proxy requirements](docker.md#proxy-requirements).

```sh
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

## Install and check both URLs

Follow the [Docker install guide](docker.md) with your actual dashboard and MCP origins. Use the dashboard origin plus `/api/auth/callback/github` for the GitHub OAuth App.

Once Patchbay starts, visit `/health/ready` on the dashboard origin from outside the server. Then [connect your first Client](docker.md#connect-your-first-client) using the exact MCP URL shown in the dashboard. If dashboard sign-in works and the Client cannot connect, check DNS and TLS for the MCP hostname separately.

Keep the bundled database for a standalone install. If your cloud provider already manages PostgreSQL, follow [Use the image with external PostgreSQL](docker.md#use-the-image-with-external-postgresql) to run Patchbay against a dedicated database over a private connection. Keep a private copy of your application secret and follow the [backup and restore guide](docker.md#back-up-and-restore) before upgrading.
