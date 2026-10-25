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

Verification before the final full run:

- `pnpm typecheck`, `pnpm lint`, and `pnpm build` pass. Lint retains existing
  informational/warning diagnostics outside this change.
- Ten focused public browser journeys pass, covering the picker, custom MCP
  authentication and replacement credential dispatch, group grants/URL copying,
  Activity filters, revoked Owner access, static/no-auth app creation, provider
  setup, and retained failed input. Desktop/mobile screenshots were inspected.
- The first focused pass exposed duplicate fixture app names, an asynchronous
  modal assertion, and collapsed-tool expectations. The selector and wait fixes
  are retained in the tests; the final focused run passes all ten.
- An earlier full run was deliberately interrupted after 90 passing cases to
  apply the final review corrections. It is not full-suite completion evidence.

Independent review used explicitly supplied source packets because collaboration
review agents lacked filesystem tools; a read-only CLI attempt also failed before
review because its configured model was unavailable. Standards found multiline
callback bodies and missing visible-select error associations; Spec found no-auth
setup copy incorrectly requesting a token. All packet findings were corrected and
confirmed against the supplied replacements. These are packet review results,
not independent whole-checkout review coverage.

The final full suite result will be appended after completion.
