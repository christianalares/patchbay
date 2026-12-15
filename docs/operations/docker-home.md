# Home server setup

Run Patchbay privately on a home server or NAS with [Docker Compose](https://docs.docker.com/compose/install/), Git and OpenSSL. Pick an HTTPS option for the devices where your browser and MCP Client run.

## Choose how to connect

- **Your existing HTTPS proxy.** Route the dashboard to `127.0.0.1:7331` and MCP to `127.0.0.1:4000`. Keep the two HTTPS addresses handy. [Proxy requirements](docker.md#proxy-requirements)
- **Tailscale.** Use [Tailscale Serve](#optional-tailscale) to get two private HTTPS addresses without opening router ports.

## Run setup

Paste this into an interactive terminal on the Docker host. The installer asks for your two HTTPS addresses, gives you the exact GitHub OAuth callback to register, and starts Patchbay and PostgreSQL. It prints a private setup code and the dashboard URL.

```sh
git clone https://github.com/christianalares/patchbay.git patchbay &&
  bash patchbay/scripts/self-host.sh home
```

Open the printed `/setup` URL, enter the code and sign in with GitHub to claim the installation. Then [connect your first Client](docker.md#connect-your-first-client). To resume an interrupted setup from the checkout, run `bash scripts/self-host.sh home`.

For future releases, [upgrade Patchbay](docker.md#upgrade-patchbay) from the same checkout.

## Optional Tailscale

Install [Tailscale](https://tailscale.com/download) on the Docker host and the devices that need access. Enable [HTTPS for Serve](https://tailscale.com/docs/features/tailscale-serve). Check existing mappings with `tailscale serve status` and use HTTPS ports 443 and 8443 if both are free.

```sh
tailscale serve --bg --https=443 http://127.0.0.1:7331
tailscale serve --bg --https=8443 http://127.0.0.1:4000
tailscale serve status
```

Enter the two HTTPS addresses printed by Serve in the installer. The dashboard usually has no port in its URL, and the MCP address ends in `:8443`. Use both URLs from a device on your tailnet. For a Client that connects from an outside cloud service, see the [VPS setup](docker-vps.md).
