# Restricted public MCP ingress

## Replace a retired Bot listener

Remove `--public-bot`, `--public-origin`, and `--public-port` from the configuration that served the Bot. Remove the HTTPS proxy or Funnel mapping to that Bot's loopback port. For a macOS LaunchAgent, stop and uninstall the owned service, then reinstall it with the same data directory and updated options. [Native service operations](native-service.md)

Start the upgraded installation and use the **MCP URL** on **Clients**. It is the collaborative OAuth `/mcp` endpoint on the dashboard origin or the dedicated MCP origin if configured. Approve access in the browser and select the Connection tools the Client needs. An unattended Client can continue using OAuth refresh credentials after that approval. Existing OAuth Clients keep their exact resource and authorization when upgrading in place. [Client grant cutover](../design/client-grants-cutover-contract.md)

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
