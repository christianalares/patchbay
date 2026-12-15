# Home server setup

Run Patchbay on a Linux home server or a NAS that supports Docker Compose. Use this guide if the browser and MCP Clients you want to use can reach your private network. Tailscale Serve gives devices on your tailnet HTTPS access without opening ports on your router.

## Set up private HTTPS

Install [Tailscale](https://tailscale.com/download) on the Docker host and on the devices that need access. Enable [HTTPS for Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) and allow those devices in your tailnet policy. On the Docker host, check existing mappings with `tailscale serve status`.

If ports 443 and 8443 are available on the tailnet hostname, run these commands on the Docker host. Preserve any existing Serve mappings. Use different free HTTPS ports if needed.

```sh
tailscale serve --bg --https=443 http://127.0.0.1:7331
tailscale serve --bg --https=8443 http://127.0.0.1:4000
tailscale serve status
```

Use the exact HTTPS origins reported by Serve in the [Docker install guide](docker.md#build-and-configure-compose). For a machine named `home.example.ts.net`, the configuration would look like this.

```dotenv
PATCHBAY_ORIGIN=https://home.example.ts.net
PATCHBAY_MCP_ORIGIN=https://home.example.ts.net:8443
```

In this example, the GitHub OAuth callback is `https://home.example.ts.net/api/auth/callback/github`, and the URL for Clients is `https://home.example.ts.net:8443/mcp`. Use the callback and MCP URL for your actual machine. If you already have HTTPS on your home network, apply the [proxy requirements](docker.md#proxy-requirements) with your own hostnames or ports.

## Install and test from a second device

Follow the [Docker install guide](docker.md) to start and claim Patchbay. Open the dashboard from a second device on your tailnet and follow [Connect your first Client](docker.md#connect-your-first-client) from a Client that runs on a device with access to the tailnet. This checks both dashboard sign-in and the Client's path to `/mcp`.

If the MCP connection originates from a service's cloud, that service needs its own route to your server. Claude's remote custom connectors connect from [Anthropic's cloud](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp). For cloud-origin Clients, use the [public HTTPS setup](docker-vps.md) or a private connection method supported by that Client, such as [Secure MCP Tunnel for supported OpenAI products](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt).

Keep a private copy of your application secret and follow the [backup and restore guide](docker.md#back-up-and-restore) before upgrading.
