# Request-scoped Owner access

The Owner requested on 2026-10-25 that Patchbay accept the address used to visit it, including localhost on the server machine, without requiring Tailscale or a configured dashboard hostname. This is a correction found during [Owner acceptance #40](https://github.com/christianalares/patchbay/issues/40) to the earlier [Owner slice #11](https://github.com/christianalares/patchbay/issues/11); neither acceptance issue nor real Google account acceptance is claimed complete here.

Starting commit: `51518ad176dfbe85dcf53694e3e77a42c79c1fcb`. Work is isolated from the existing unfinished dashboard/provider edits. [ADR 0019](../adr/0019-request-scoped-owner-origins.md) and the amended [Owner contract](owner-access-contract.md#origin-proxy-and-browser-request-boundaries) record the revised decision.

Owner login, sessions, management, setup guidance and upstream callbacks follow the validated request host and protocol. Host-only cookies and exact same-origin JSON/custom-header checks remain mandatory. The operator's HTTPS terminator preserves Host and overwrites the protocol header. Non-loopback listening and Compose no longer require an explicit advertised origin; consumer protocol issuer/resource identity remains the separately configured advertised origin. HTTP callbacks on localhost/literal loopback work with ordinary HTTPS providers, while HTTP issuer endpoints still require the controlled development seam.

## Verification so far

- Public CLI/server/browser regressions were observed failing before each correction: alternate-host Owner access was forbidden, non-loopback startup without an origin failed configuration, alternate-host guidance retained the old callback, ordinary loopback OAuth setup was unavailable, and Owner client registration on an alias was forbidden.
- The corrected alternate-host login, startup, guidance and loopback-OAuth cases pass. All 14 Owner cases passed before the final raw-Host middleware/client-registration follow-up; a subsequent six-case focused run passed login, TLS cookies, startup, callback guidance, loopback OAuth and duplicate wire-Host rejection.
- `pnpm build`, `pnpm typecheck` and `pnpm lint` pass for the implementation before the final client-registration regression. Final source checks, independent review and the whole suite follow below.
- `docker compose config --quiet` could not run: this host's Docker CLI has no Compose subcommand. No image build or container execution is claimed.

The real Gmail app setup remains pending. No Google OAuth client or provider grant has been created by this change.
