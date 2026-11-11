# Slack setup within Connections — #50 follow-up

The Owner approved keeping Add connection as the app picker, with no Apps menu
or generic Enable state. First Slack setup collects the Client ID within the
Connection flow. Later workspace Connections reuse the saved app and continue
directly to Slack authorization. The Slack group and authentication pages link
to shared app management under Connections, with a return to the originating
Connection when applicable. The Slack card is removed from general Settings.
Other apps keep their existing sign-in, token or unauthenticated setup paths.
The [dashboard guide](../agents/dashboard.md) and
[Slack contract](slack-web-api-contract.md) record the accepted behavior.

The fixed baseline is `dd3e6288dad4ac21a91ffb807dc44b008e55f18d`. Application,
test, dependency and release inputs are
`94603dee9ba379a83545d23c1782cfc9c6fe2fe0`; later changes are delivery evidence.
No service, schema, scope, credential or permission semantics changed.

## Verification and review

`pnpm build`, `pnpm typecheck` and `pnpm lint` pass: five build tasks, nine type
tasks and five lint tasks. Existing informational lint diagnostics remain.

The public browser journey first failed because a second workspace still offered
app registration instructions instead of the configured-app path. After the
change, three focused cases passed. Independent review then identified that a
background registration refresh could give a reviewed creation draft newer app
authority. A browser test reproduced authorization under the changed Client ID.
The fix captures the app registration at preview submission and retains it after
successful preview until explicit Edit details/review. A stale start preserves
the Connection and opens authentication recovery without saving an app binding.

The final source run passed all three selected cases in 23.9 seconds:

```sh
PATCHBAY_TEST_COMMAND_TIMEOUT_MS=15000 pnpm --filter @patchbay/cli test \
  slack-web-api.spec.ts notion-oauth.spec.ts vercel.spec.ts \
  --grep 'Slack setup stays|Notion opens consent|Vercel setup explains' --workers=2
```

This covers first Slack setup, subsequent direct authorization, shared management
and return links, unchanged existing app bindings, removal from Settings, stale
preview rejection/recovery, automatic Notion consent and static Vercel token setup.
The Slack browser journey also checks mobile overflow. Its
[desktop](qa/slack-app-setup/desktop.png) and
[mobile](qa/slack-app-setup/mobile.png) screenshots were visually inspected.
No full suite was started. Local logs and receipts use
`/tmp/patchbay-slack-flow-*` outside the checkout.

Two independent read-only reviews covered `dd3e628...b7bbc1a` and the follow-up
through `94603de`. Standards found the draft-authority issue above and confirmed
its resolution with no further findings. Spec found no actionable findings and
also confirmed the follow-up. Neither reviewer changed files or ran checks.
Standards: zero unresolved (one resolved). Spec: zero unresolved.

## Installed result

The tested archive is
`release/patchbay-0.1.0-slack-flow-94603de-darwin-arm64.tar.gz`, SHA256
`6ad7e674a9c50ade4f8013320c11158a466fde61b9bfe34d08c516a8eb716968`.
All 1,241 deployed symlinks resolve inside the extracted release. The Slack
browser journey also passed against that extracted CLI/runtime in 12.8 seconds.

A private stopped-state data/service backup and the previous runtime were
retained before promoting the tested release. The server is ready. Installation
identity, encryption key, all 18 Connections, the saved app registration, app
bindings, credentials, Access Groups, policies, Client Authorizations and service
configuration matched across the upgrade.

Live browser verification confirmed the Slack group action, shared app form with
the existing Client ID, return to the original authentication page, removal from
general Settings, and the configured-app path in Add connection → Slack. No new
live Connection or Slack grant was created during this verification. No issue
was closed by this follow-up.
