# Dashboard simplification after Owner feedback

Scope: the Owner's 2026-10-25 request to simplify Connections, Access Groups,
Activity, and the setup email label. This follows the usability review in
[H5 / #40](https://github.com/christianalares/patchbay/issues/40); it does not close
the remaining Owner, provider, client, or native lifecycle acceptance gates.

Starting commit: `6b1e170d1848dd1832c8ee46bfc56f16184beeca`.
Working branch: `codex/dashboard-simplification`.

The requested behavior is implemented in the [dashboard rules](../agents/dashboard.md):

- Add connection offers the bundled Notion, Gmail, and Calendar apps and a custom
  MCP form. App setup uses the existing validated catalog services. Source/import
  administration is removed from the browser; catalog CLI/API support remains.
- Groups expose connections, permissions, their MCP URL, enrollment password,
  and connected clients. Activity becomes a compact log with optional filters.
- Setup, login, and account settings label the existing Owner identifier as Email.
  Google setup has client ID/secret fields, and saved static connections have a
  direct Update token action. Existing credentials and permission contracts remain
  in force, including explicit internal-network and plaintext-credential consent.

The MCP form uses the existing supported authentication profiles: no authentication,
one protected HTTP authentication header, bearer token, or upstream OAuth. It does
not expand the upstream transport contract to arbitrary sets of headers.

Verification and review results will be recorded after the checks finish.
