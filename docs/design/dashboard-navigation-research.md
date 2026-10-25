# Dashboard navigation research — #45

The Owner requested clearer pages and fewer modals/dropdowns. Research preceded
the design, against the integrated #43/#44 baseline `aab0600`.

## Inspected dashboard

The actual authenticated dashboard had provider-grouped cards opening one
Connection inspector dialog. Credentials, technical settings, and all tools were
disclosures inside that inspector. Editing or authentication replaced it with
another dialog; an Access Group inspector opened a second tool-policy dialog.
The live Bank Data and Memories Connections were saved and usable, with 10 and
11 observed tools respectively. A "Saved connection" card did not say whether
current upstream access had been checked.

The actual installation was inspected through Chrome accessibility state.
Chrome screenshot capture timed out; the controlled installation rendered the
same baseline dashboard for [the inspected before image](qa/dashboard-navigation/before-desktop.png).
Controlled data keeps private account details out of published screenshots.

## Official Executor references

[Executor's website](https://executor.sh) links its official
[UsefulSoftwareCo/executor repository](https://github.com/UsefulSoftwareCo/executor).
Source was inspected at `7957647c53d0f0fb24572d6467859b45c182f3a7`:

- [`integrations.tsx`](https://github.com/UsefulSoftwareCo/executor/blob/7957647c53d0f0fb24572d6467859b45c182f3a7/packages/react/src/pages/integrations.tsx)
  uses browse/detail navigation and rows with clear identities and direct actions.
- [`integration-detail.tsx`](https://github.com/UsefulSoftwareCo/executor/blob/7957647c53d0f0fb24572d6467859b45c182f3a7/packages/react/src/pages/integration-detail.tsx)
  separates account management and tools rather than putting every operation in
  one stacked inspector.
- [`integration-health-summary.tsx`](https://github.com/UsefulSoftwareCo/executor/blob/7957647c53d0f0fb24572d6467859b45c182f3a7/packages/react/src/components/integration-health-summary.tsx)
  derives status from completed health checks and does not invent a verdict for
  an unchecked connection.
- [`McpRemoteIntegrationFields.tsx`](https://github.com/UsefulSoftwareCo/executor/blob/7957647c53d0f0fb24572d6467859b45c182f3a7/packages/plugins/mcp/src/react/McpRemoteIntegrationFields.tsx)
  distinguishes authentication needs, connected previews, and tool counts.

These informed linked setup/detail pages, separate Authentication/Tools views,
visible authentication/access-mode choices, and an explicit refresh result.
Patchbay retains its own Base UI forms, backend policy, SQLite installation and
Owner/consumer separation. Executor accounts are not Patchbay Credential Scopes:
scopes share one explicitly Owner-declared source; distinct accounts stay in
distinct Connections. Owner labels remain unverified identity.

## Chosen flows

Connections → Add Connection → app or MCP setup → Connection Overview.
Each Connection has linked Overview, Authentication, Tools, and Settings pages.
Token replacement, OAuth consent confirmation, OpenAPI import/security, and
provider update review have their own addressable pages. Old OAuth callback
query parameters still route to the correct authentication/update page.

Access Groups → named group → named Connection's tool policy. Group create and
rename are pages. Password reveal/reset and destructive confirmations remain
short overlays. Navigation remains available when forms fail.

The UI shows saved credentials and last observed tools honestly. An explicit
refresh reports its result for the configuration checked; configuration changes
require another check. There is no invented persistent health timestamp or
claim that discovery proves a consumer's next call will succeed.

The authoritative interaction rules are in the
[dashboard guide](../agents/dashboard.md). Rendered QA, source-specific checks,
independent reviews, and retained-installation evidence are recorded in the
[delivery outcome](dashboard-navigation-delivery.md). Subjective Owner acceptance
and native lifecycle proof remain separate under #40.
