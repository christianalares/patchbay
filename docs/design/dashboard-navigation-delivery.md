# Dashboard navigation delivery — #45

Connections, authentication, tools and permissions now use linked pages with
direct actions. Browser Back, reload and deep links preserve useful navigation;
failed and stale forms retain their input. The retained installation runs the
verified extracted release, with its credentials and grants unchanged.

Requirement: [issue #45](https://github.com/christianalares/patchbay/issues/45),
after #43/#44. Baseline: `aab060064acc0e71f4b5811a6c06a099e0959a02`.
Reviewed, whole-tested and packaged source:
`86c782dd4024eaa5eb26404faeb7dfcf938c2c1b`. Later changes record delivery,
reviews and screenshots only.

## Result and design evidence

[Research](dashboard-navigation-research.md) records the actual pre-change
dashboard and the four inspected official Executor source files, frozen at
`7957647c53d0f0fb24572d6467859b45c182f3a7`. Browse/detail navigation, separate
authentication/tools views and completed-check health informed the design.
Patchbay retains its own domain, SQLite installation, exact credential bindings,
shared services and Owner/consumer security boundaries.

- Connection Overview, Authentication, Tools and Settings are real routes.
  Add/setup, token replacement, OAuth confirmation, provider updates and
  OpenAPI import/security also have addressable pages.
- Access Group create, detail, rename and per-Connection tool policy use pages.
  Core inspectors no longer stack overlays. Short destructive confirmations
  and enrollment-password proof/reveal/reset remain overlays.
- Common authentication and access-mode choices are visible radio choices.
  The installed official shadcn CLI generated the Base UI radio primitive;
  shared forms keep existing TanStack Form validation and typed icons.
- New remote MCP setup defaults to supported protocol `2025-11-25` and keeps
  protocol/network machinery in advanced settings. Existing tokens can remain
  safely saved during compatible edits.
- Authentication shows the primary credential once, named additional scopes,
  and the common Owner-declared source. Different source accounts remain
  separate Connections. These labels do not claim provider-verified identity.
- Health distinguishes saved credentials, previous tool observations and a
  completed explicit refresh. Its result belongs to the checked revision.
  Empty discovery, unfinished OAuth and deliberate no-authentication states
  have accurate copy and credential counts.
- Cached refetch errors keep mounted drafts; successful background refreshes
  do not give old input a newer revision. Provider-update drafts also retain
  their original catalog snapshot. Global unauthorized cleanup remains shared.
- Legacy OAuth return parameters still reach the correct confirmation/update
  page. API/CLI services, validation and live permission enforcement remain
  shared.
- The client MCP URL now uses the trusted advertised consumer origin, including
  when the Owner dashboard uses localhost. This fixes the old window-origin
  construction under ADR 0019 without changing configured origins or policy.

The [dashboard guide](../agents/dashboard.md) is the authoritative convention;
its page/overlay and failed-draft rules were updated coherently.

## Rendered QA

These inspected screenshots use controlled data, not private retained payloads:

- [Before, desktop](qa/dashboard-navigation/before-desktop.png).
- [Authentication, desktop](qa/dashboard-navigation/authentication-desktop.png).
- [Tools, desktop](qa/dashboard-navigation/tools-desktop.png).
- [Authentication, mobile](qa/dashboard-navigation/authentication-mobile.png).
- [Access Group and client setup, mobile](qa/dashboard-navigation/access-group-mobile.png).

The desktop and 390px mobile layouts wrap without horizontal overflow. Public
browser checks cover labeled controls, heading focus, links, history, reload,
direct routes, actual clipboard output, failed token input and stale drafts.
The authenticated retained dashboard was separately inspected through its
visible accessibility state. Chrome screenshot capture timed out there, so
published pixels come from the equivalent controlled installation.

## Source-specific checks

| Check | Source | Result |
| --- | --- | --- |
| `pnpm typecheck` | `86c782d` | 9/9 tasks |
| `pnpm lint` | `86c782d` | 5/5 tasks |
| Changed public UI journeys, selected files/cases | `5d2099a` | 31/31, 2.0m |
| Final dashboard and controlled Memories cases | `86c782d` | 6 passed, 1 expected external opt-in skip, 21.7s |
| `pnpm test`, frozen final whole run | `86c782d` | 520 passed, 0 failed, 5 expected skips, 38.0m |
| Chained actual build-cache regression | `86c782d` | 1/1, 32.6s; five MISS then five HIT tasks, real Owner journeys in both |
| `pnpm release` | `86c782d` | assembled; all five build tasks cached |
| Extracted-package cases below | `86c782d` | 20/20, 0 skips, 123.35s |

The whole run includes the two actual sibling Memories scenarios against a fresh
disposable PostgreSQL 18.6/pgvector 0.8.7 cluster, plus both genuine retained
legacy launchers. Its five skips are the Docker Compose prerequisite, two real
Bank Data opt-ins, one real Memories opt-in and a native-command case for an
unsupported platform. The three provider opt-ins passed separately against the
extracted package. The fresh cluster had zero fixture databases before stop;
its server and exact owned directory were removed after verification.

The 31-case gate covers every changed browser journey, including OAuth returns,
catalog updates, scope consolidation, OpenAPI/security, group grants, permission
modes/classifications, reset/reveal, failed input and concurrent revisions.
Unrelated cases in the same files run in the final whole suite.

Extracted checks use `PATCHBAY_TEST_CLI` pointing inside the durable extracted
archive, with `pnpm --filter @patchbay/cli test` and these selections:

```text
tests/dashboard.spec.ts
tests/catalog-updates.spec.ts:5
tests/catalog-updates.spec.ts:93
tests/credential-scopes.spec.ts:765
tests/upstream-oauth.spec.ts:399
tests/notion-oauth.spec.ts:11
tests/memories.spec.ts
tests/restore-migration.spec.ts
tests/real-bank-data.spec.ts
tests/real-memories.spec.ts
```

The controlled Memories variables and private real-provider opt-ins follow the
[Memories delivery](memories-connection-delivery.md) and
[credential-scope delivery](mcp-credential-scopes-delivery.md). Turbo explicitly
passes through only the two controlled Memories variables for the whole run.
The T22 and pre-scope launcher variables point to retained genuine releases;
they do not substitute current source for historical migration evidence.

Meaningful REDs reproduced the missing page, dirty input loss on background
failure, provider drafts adopting newer authority, and the wrong advertised
resource. All became GREEN. The first broad targeted pass had seven old-dialog
locator failures; all were corrected to assert the actual page/link/radio
behavior, retaining security and stale-input assertions. Earlier fixture
mistakes, compilation failures and complete failure contexts remain in local
logs. An initial Python wrapper import failure occurred before starting pnpm;
there was one actual final whole run. No failed whole run is omitted.

Independent [Standards](reviews/dashboard-navigation-standards.md) and
[Spec](reviews/dashboard-navigation-spec.md) reviews are **CLEAR** at `86c782d`.
The original findings and follow-up confirmations are retained separately.
Final findings: Standards **0**, Spec **0**.

## Package and retained installation

The durable `darwin-arm64` archive contains source `86c782d`, uses Node
`24.21.0`, is **258,644,532 bytes**, and has SHA-256
`9554730d649a64afef9571db13fba0084e5fbbe040db14f5b3904be3ed08e8d8`.
All **1,241** extracted symlinks exist and resolve inside the package.

The former runtime was gracefully stopped and the new versioned extracted
runtime launched in a detached session with stdin `/dev/null` and a regular
private log. A separate command confirmed parent PID 1, an independent process
group and readiness. Bind address, consumer origin and durable installation
directory remain the same. No service configuration was installed or changed.

Read-only canonical row hashes match across **all nine preservation tables**
before upgrade, after boot and after both supported tool refreshes: Connection,
tool observations, Access Group, grants, tool policy, consumer enrollment,
Client Authorization, upstream OAuth setup and catalog. A separate exact
credential/configuration hash also matches. No installation rows were edited
directly.

The retained Bank Data Connection still has primary plus Bookkeeping
credentials, ten available tools routed seven/three, and ten existing Selected
approvals. Memories still has its exact saved write credential, eleven available
tools and no additional scope. Both remain ready on `2025-11-25`; both new pages
successfully refreshed discovery against the actual upstream service. The
retained group page displays the configured consumer URL from the localhost
Owner dashboard, with existing grants unchanged.

The package's real-provider cases use separately normally enrolled disposable
Selected consumers and the exact saved secrets reused privately in process.
Both Bank Data credential orders and actual Memories reads succeed; mutations
and removed permissions are denied. **No genuine financial or knowledge
mutation was attempted.** Fixture mutations use only disposable controlled data.

This establishes provider access separately from retained client
interoperability. Existing Raycast/other retained consumer interoperability,
login/reboot lifecycle and subjective Owner acceptance remain unclaimed under
[issue #40](https://github.com/christianalares/patchbay/issues/40).
The parent specification #1 remains open.
