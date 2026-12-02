# Portless for parallel local development

Investigated on 2026-12-02 with Portless 0.18.1, Node 24.21.0 and macOS.

## The same project URLs on both Macs

Run one Portless proxy on the development Mac and forward the working Mac's loopback port to it using OpenSSH over Tailscale. A browser opening `http://patchbay.localhost` contacts its own Mac. The SSH tunnel carries the HTTP request, including its original hostname, to the development Mac. Portless can then route every project by name. This uses one tunnel across all projects. [Localhost resolution](https://www.rfc-editor.org/rfc/rfc6761#section-6.3) · [OpenSSH local forwarding](https://man.openbsd.org/ssh.1#L) · [Portless routing](https://portless.sh/#how-it-works)

For HTTP, start the host proxy with `pnpm dlx portless@0.18.1 proxy start --unprivileged`. A Vite project with Portless installed can use `"dev:portless": "portless myapp vite"`. The explicit name keeps its bookmark stable across branches.

On the working Mac, forward `localhost:80` to `127.0.0.1:80` on the host. Binding the client's loopback port 80 can require administrator privileges. To try the routing first using ordinary SSH credentials, use `ssh -NT -o ExitOnForwardFailure=yes -L localhost:8080:127.0.0.1:80 user@dev-host` and open `http://myapp.localhost:8080`. Keep the connection open while working. A browser that requires explicit host entries for these names, such as Safari on some macOS setups, needs them on the working Mac. [Portless unprivileged mode](https://portless.sh/commands#unprivileged-mode)

For Patchbay authentication, run the proxy in HTTPS mode, forward 443, trust the development Mac's public Portless CA certificate on the working Mac and configure the dashboard and MCP origins to match their HTTPS project names. [Portless HTTPS](https://portless.sh/https) · [Patchbay development setup](../../README.md#develop-the-full-stack)

A local test ran two distinct HTTP apps behind Portless and one OpenSSH forward on a high port. Requests to both names returned the corresponding app and the original Host header. Remote Login was enabled on the development Mac. Authentication from the working Mac and its browser's name resolution were outside this test.

## Running another project alongside Patchbay

Run Patchbay with `pnpm dev`. In a second project whose dev script starts Vite, run the following from the directory containing its `package.json`.

```sh
PORTLESS_UNPRIVILEGED=1 pnpm dlx portless@0.18.1
```

Portless reads the project name and dev script, gives Vite an available port and prints an address such as `http://project-one.localhost`. The unprivileged mode uses port 80 on macOS and skips certificate installation. The default HTTPS mode uses 443 and may prompt for administrator access to set up local trust. For separate checkouts of the same app, worktree-aware naming adds the branch label to the hostname. [Getting started](https://portless.sh/) · [Unprivileged mode](https://portless.sh/commands#unprivileged-mode)

In the local trial, two Vite projects with identical dev scripts started together on ports 4760 and 4653. Requests to their two hostnames through one HTTPS proxy each returned the corresponding project's HTML. A separate run verified the command above on the standard HTTP port.

### With existing Tailscale Serve routes

On the development Mac, `tailscale serve status` showed several tailnet HTTPS ports forwarding directly to the same loopback ports. Four destinations (4000, 4173, 4983 and 4984) fall in Portless's automatic 4000–4999 backend range. When a destination has no listener, another app can take that port and receive requests through the old tailnet URL. For a local-only trial on this Mac, use an available backend port outside the configured Serve destinations, for example `PORTLESS_UNPRIVILEGED=1 pnpm dlx portless@0.18.1 run --app-port 6317`. [Port assignment](https://portless.sh/configuration#port-assignment) · [Portless command reference](https://portless.sh/commands#run-an-app)

For private access from a second device, add `--tailscale` after the app port. Portless 0.18.1 reads the existing Serve configuration, chooses an available tailnet HTTPS port and prints the device URL. The share belongs to that dev run. Keep the existing Serve routes and advertised origins for Patchbay clients that use stable addresses. This follow-up inspected the Serve configuration read-only. [Portless 0.18.1 Tailscale integration](https://github.com/vercel-labs/portless/blob/v0.18.1/packages/portless/src/tailscale.ts)

## Running two Patchbay worktrees

Each checkout needs three available backend ports. The site defaults to 3005, the dashboard to 3006 and human MCP to 4005. The latter two share a process and advertise distinct OAuth origins. Giving the root dev command one Portless port leaves those listener choices unresolved. [Development topology](development-topology.md) · [Site configuration](../../apps/site/vite.config.ts) · [Server configuration](../../apps/server/runtime/configuration.ts)

A dev launcher could choose all three ports, register one hostname per listener, then pass the ports and both advertised HTTPS origins to the existing root command. Static aliases map names to ports the launcher supplies. For GitHub sign-in, register the dashboard callback URL used by each checkout. [Portless aliases](https://portless.sh/commands#alias-static-routes) · [Patchbay development setup](../../README.md#develop-the-full-stack)

The HTTPS trial used a temporary SQLite installation, the built Patchbay server, two aliases and a certificate trusted only by the test client. Dashboard readiness and setup returned 200. The MCP endpoint returned the expected 401, and its discovery document named the correct MCP resource and dashboard issuer. This covered HTTPS routing and discovery. End-to-end GitHub sign-in and a full two-worktree launch remain untested.
