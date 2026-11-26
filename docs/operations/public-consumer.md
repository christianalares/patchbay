# Restricted public MCP ingress

Choose the ingress settings for the installation's mode. Each mode uses a separate loopback port and an operator-managed HTTPS proxy.

## Expose one collaborative Bot

Create the Bot and grant its required tools from the private Workspace dashboard. Copy the Bot UUID from the last segment of its details URL. Issue a token for the connector in the same dashboard.

```sh
patchbay serve --data-dir "$HOME/.patchbay-pilot" --host 127.0.0.1 --port 7331 \
  --origin https://pilot-private.example \
  --public-origin https://pilot-public.example --public-port 7332 \
  --public-bot EXISTING_BOT_UUID
```

Supply all three public options once. Use the dedicated HTTPS origin as it will appear on the wire, with a lowercase hostname and any non-default port. Use the origin without a trailing slash, credentials, path, query, or fragment. Its Host and the loopback port must each differ from their private equivalents. Use an existing Bot from this collaborative installation. Keep the GitHub OAuth credentials in the server environment as required for private sign-in.

Terminate TLS at the proxy and forward to `http://127.0.0.1:7332` in the listener's network namespace. Preserve the exact public Host, the raw request target, and the MCP method, headers and body. Preserve one `Authorization` header for the connector's Bearer token. Reject ambiguous targets or duplicate Host or Authorization at the proxy, or pass them through unchanged for Patchbay to reject. Strip incoming forwarding metadata and omit proxy-generated `Forwarded`, `Via`, `X-Forwarded`, `X-Forwarded-*`, `X-Original-*`, `X-Real-IP` and `X-Rewrite-URL` headers on requests to this listener. Patchbay uses its configured origin and the socket peer here.

The Bot listener enforces a 16 KiB HTTP header budget and checks every field it accepts. Configure the proxy to reject requests that exceed its own header limits. A valid target and Host can receive 503 while startup is pending. The listener admits MCP work after both sockets bind and startup records the private origin.

Connect the remote MCP client to `https://pilot-public.example/mcp` with `Authorization: Bearer <Bot token>`. Check for a 401 from `/mcp` without a token and a 404 from `/health/ready` and OAuth discovery paths. With the token, initialize MCP, list tools and try a permitted tool against the intended Connection. Bot token expiry, revocation and grant edits apply on the next request. The same Bot token also works on the private MCP endpoint under its live grants. The public listener accepts only the configured Bot's bearer authority and serves only exact `/mcp`.

To remove access, revoke the connector's token in the private dashboard. To remove the ingress, remove its proxy mapping and restart without the three public flags. The other installation's public Access Group mapping can serve its current clients throughout the pilot. The approved pilot hostname and real Grok connector verification are tracked in [#68](https://github.com/christianalares/patchbay/issues/68) and [#81](https://github.com/christianalares/patchbay/issues/81).

## Expose one Owner Access Group

Keep the primary listener and its advertised origin for private clients. Add a second, restricted listener in the same process with all three options:

```sh
patchbay serve --data-dir "$HOME/.patchbay" --host 127.0.0.1 --port 7331 \
  --origin https://private.example:7331 \
  --public-origin https://public.example \
  --public-access-group EXISTING_GROUP_UUID --public-port 7332
```

Replace both example origins and the UUID. The public origin must be a distinct HTTPS origin without a path. The public port always binds to `127.0.0.1` and must differ from the primary port. A missing group or occupied listener prevents startup. For a macOS service, use these options on `service install`; changing installed options requires stopping, uninstalling and reinstalling the owned service with the same preserved data directory. See [native service operations](native-service.md).

Before exposing it, check discovery through the loopback listener with the intended Host:

```sh
curl -i -H 'Host: public.example' \
  http://127.0.0.1:7332/.well-known/oauth-protected-resource/mcp/EXISTING_GROUP_UUID
curl -i -H 'Host: public.example' http://127.0.0.1:7332/connections
```

The metadata must name the exact public group resource and public `/oauth` issuer. `/connections`, Owner login/API, health/status and other groups return 404. An unauthenticated request to the selected MCP resource returns 401 with its discovery challenge. Inspect the configured group's grants privately before approving a consumer.

### Tailscale Funnel

Prefer a dedicated Tailscale node identity and hostname for public ingress when the existing node also serves private HTTPS clients. Use that public node's exact `machine.tailnet.ts.net` name as the public origin. A small operator-managed [tsnet reverse proxy](https://tailscale.com/docs/reference/tsnet-server-api) can have its own identity on the same physical machine and forward only to `127.0.0.1:7332`; Patchbay still has one process and database. Keep this infrastructure outside the application's runtime and dependencies.

For an ordinary Tailscale node chosen for public ingress, preserve existing Serve mappings. After verifying the restricted listener, publish only that listener:

```sh
tailscale funnel --bg --https=443 http://127.0.0.1:7332
tailscale funnel status
```

Tailscale may require operator approval to enable Funnel. This creates a publicly reachable HTTPS endpoint on port 443; do not forward it to the primary port. Funnel and certificates are operator infrastructure. See [Tailscale's Funnel CLI](https://tailscale.com/docs/reference/tailscale-cli/funnel).

When moving an existing public client to a dedicated hostname, preserve the primary origin and data directory, change only the public origin, then reconnect the public client at its new exact resource URL. Its old OAuth authorization belongs to the previous origin. Verify real public client use before removing the old node's Funnel mapping. Check public DNS withdrawal and private access before removing any device-specific DNS workaround. A DNS alias pointing to the original Funnel does not separate the original node's public and private DNS behavior.

#### Check existing private clients

Enabling Funnel publishes public DNS records for the node's hostname. When that hostname also serves private ports, verify the existing clients on their actual devices with their normal DNS and privacy settings. Include private HTTPS discovery, client sign-in and tool use. Comparing Serve mappings and testing from the server's own MagicDNS resolver establishes only part of that continuity.

Some iPhone configurations can fail to reach private HTTPS ports when the hostname also has public Funnel addresses. Tailscale records this [Private Relay compatibility issue](https://github.com/tailscale/tailscale/issues/21677). Its maintainers describe a [DNS compatibility setting](https://github.com/tailscale/tailscale/issues/12563), `disable-split-dns-when-no-custom-resolvers`, which disables an iOS DNS battery optimization. If using that workaround, back up the existing tailnet policy, add the attribute only for the affected device, preserve the other policy entries, and reconnect Tailscale on that device before testing again with its normal privacy settings. A successful device-specific workaround does not establish compatibility for other clients or remove the public/private hostname interaction.

#### Connect the public client

Connect the hosted MCP client to `https://machine.tailnet.ts.net/mcp/EXISTING_GROUP_UUID`, as shown in the Access Group's **Public MCP URL**. Its normal OAuth flow asks for that group's Enrollment Password and explicit consent. No Patchbay CLI is required on the consumer's computer. This listener supports standard remote MCP discovery and OAuth; the optional Patchbay consumer CLI's installation-status preflight is unavailable here.

The public listener also serves the consumer OAuth discovery, registration, authorization, token and consent assets needed by that flow. All grants remain subject to the selected group's live policy, Client Authorization revocation and access reset. Private and public clients have separate OAuth records and cookies. Existing private clients keep their exact resources. Restoring a backup retains the installation's existing fresh-authority rules. See the [security contract](../design/public-consumer-ingress-contract.md).

For Grok Bot, custom app connections are shared by Bots on the same Grok account. Patchbay still restricts this connection to the chosen Access Group. Complete the initial login and consent in Grok's connection flow; a successful synthetic client test alone does not establish Grok compatibility. See [Grok Bot apps](https://docs.x.ai/grok-bot/computer-and-apps).

### Remove Owner public access

Disable only this mapping with `tailscale funnel --https=443 off`, then remove all three public options from the server or reinstall the native service without them. Preserve other Serve mappings. Revoking a Client Authorization or resetting the group's access in the private dashboard stops its corresponding authority on both listeners without waiting for a restart. Disabling the listener does not delete its saved records; use explicit revocation when access must remain revoked after re-enabling it.
