# Dashboard appearance and Google OAuth follow-up

Bounded Owner-requested work under [#40](https://github.com/christianalares/patchbay/issues/40)
and [#38](https://github.com/christianalares/patchbay/issues/38).
Baseline: `ccd1838677d0c7dde03ee09c6318add54beca271`.
Application changes: `cd11d3e1731dcb2713d8ac747db62da7090fcb04`.
The concurrent port migration, `525b702`, remains intact in the shared checkout.

## Delivered behavior

- Light, Dark and System appearances, with a persistent preference, live system
  changes, cross-tab synchronization and application before hydration. Blocked
  storage still permits choosing an appearance for the current page.
- A clearer responsive header, navigation and connection cards using semantic
  theme tokens. Bundled Gmail, Google Calendar and Notion logos come from SVGL;
  their local assets retain license and source information. Custom apps and MCP
  servers retain the generic connection icon.
- Google setup guidance explains production status and the Testing grant limit.
  The [dashboard guide](../agents/dashboard.md) owns the appearance conventions.

Inspected controlled screenshots: [before](qa/dashboard-appearance/before.png),
[light](qa/dashboard-appearance/apps-light.png),
[dark](qa/dashboard-appearance/apps-dark.png), and
[390px dark](qa/dashboard-appearance/apps-dark-mobile.png).

## External configuration and real use

The Owner approved a public information site and publication of the existing
Google OAuth application. The [information site](https://patchbay-info-christian.c-alares.chatgpt.site),
[privacy policy](https://patchbay-info-christian.c-alares.chatgpt.site/privacy/)
and [terms](https://patchbay-info-christian.c-alares.chatgpt.site/terms/) were
published with Sites, visually inspected and checked for successful HTTP responses.
The independent site source is retained in the task's visualization directory;
no installation credentials were published.

In Google project `patchbay-integrations`, Patchbay Gmail now shows **In production**.
Its existing Gmail read-only scope is unchanged. The app remains unverified;
production publication is not Google verification or a promise that grants never
expire. Newly authorized grants avoid the Testing-specific seven-day limit.

The later `redirect_uri_mismatch` came from Google retaining only port 3000
callbacks after the separate migration to 7331. Added exact localhost HTTP and
tailnet HTTPS callbacks on 7331, preserving the existing registrations. Verified
the saved client values against Patchbay's public issuer/app binding. No client
secret, token or encrypted credential was read or changed for this repair.
The Owner then completed a fresh Snouts authorization and reported **"works!"**.

Tailscale Serve already forwards HTTPS on 7331 to HTTP on `127.0.0.1:7331`.
The canonical dashboard is `https://krilles-privat.tailce50d4.ts.net:7331`;
its installation-status endpoint returned ready with the preserved installation ID.
Port 443 currently forwards another local service, so its route was preserved.
No router port opening or Funnel exposure was needed.

## Validation and limits

- `pnpm typecheck`: 9/9 tasks; `pnpm lint`: 5/5 tasks, with existing unrelated
  warnings. Source: `cd11d3e` application and test inputs.
- Focused dashboard journeys: 7 passed; final appearance cases: 3 passed.
  Light/dark desktop and mobile screenshots were inspected.
- The first full run was interrupted when another chat changed shared build
  outputs. It is not a passing result. Its chained build-cache regression passed.
- The port migration's complete run on `525b702` reported **521 passed, 9 skipped,
  1 failed**. The failure counted the theme selector's hidden input as a recovery
  form. The test now asserts that the recovery main content contains no inputs,
  preserving its intent while allowing the global appearance control.
- After that test-only correction, `pnpm --filter @patchbay/cli test
  tests/recovery.spec.ts tests/dashboard-appearance.spec.ts`: **7 passed** in 44.9s.
  `pnpm test:build-cache`: **1 passed**, five build tasks MISS then HIT and real
  Owner journeys after both builds. Final `pnpm typecheck` and `pnpm lint` passed.
  No application behavior changed after the complete run; a fresh all-green full
  suite has not been claimed.
- Spec and standards reviewers reported no actionable findings from the supplied
  source descriptions, but could not access the checkout. This limited review
  does not replace an independent review of the committed diff.

These results do not close the broader real-provider/client acceptance in #38,
the full Owner UX acceptance in #40, or the parent specification.
