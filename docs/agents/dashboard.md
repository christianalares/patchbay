# Dashboard conventions

## Everyday workflows

The [hosted dashboard](../adr/0036-use-environment-controlled-signup-for-hosted-accounts.md) opens on GitHub sign-in for visitors and Connections for signed-in Users. A configured self-hosted collaborative dashboard uses the same landing pages. A fresh self-hosted installation opens on setup, and installations that support operator recovery link to it from sign-in.

The collaborative dashboard opens on Connections and links to Workspaces, Connections,
Clients, and Activity. Keep the signed-in GitHub profile in the sidebar footer.
Workspace filters default to all accessible Workspaces and can narrow the view to
one Workspace. Links from a Workspace open the shared Connections page with that Workspace selected. Show the owning Workspace on
each Connection and require an eligible destination at creation.
The app library is a searchable card grid with category filters. Supported apps link directly
to setup, and unsupported integrations are labeled with their availability.
Shared members can read the roster. Members and Invitations share a toolbar for
roles that can issue invitations. Management actions follow the actor’s current role. Clients shows the signed-in User's OAuth
authorizations for interactive apps and unattended automations. Collaborative Activity shows the most recent 250 provider
tool call results from the current server process, with workspace-wide visibility
for owners and admins and personal call visibility for members. The Activity table
opens newest first with Client logos and an initials fallback. Caller, IP address,
User-Agent, duration, and application error codes are available through the
Columns menu and call details. The call volume chart bins the two hours ending
at the latest call's ten-minute boundary in UTC, using the loaded Activity data.

Use linked pages for app selection, setup, and a Connection’s Overview,
Authentication, Tools, and Settings. Show saved configuration, last observed tools,
and the result of a live refresh separately. Retain drafts and their pinned
revisions through ordinary refresh failures. Reset a draft after confirmed
success or an explicit discard.

Show the exact advertised MCP resource on Clients. Bundled provider setup uses
the app’s supported credentials and callback. Keep provider setup within the
Connection flow and use the deployment-configured app for Slack OAuth.

## Components and styling

Use TanStack Start with React, Tailwind, and shadcn components built on Base UI. Vega is the registry style. The Owner-approved direction uses neutral card/table surfaces and restrained status colors; see the [shadcn dashboard delivery](../design/dashboard-shadcn-delivery.md).

Use actual service data for production summaries and label their time and pagination scope. Keep fictional prototype counts separate from the protected dashboard. Use the shared `Collapsible` with a styled, labeled button when adding or updating a dashboard disclosure. Keep collapsed form fields mounted so they retain their input and pinned revision.

Add supported primitives through the official shadcn CLI/registry in the owning application. Check compatibility with the selected versions rather than recreating primitives from memory or mixing older Radix-based reference implementations into the Base UI setup.

Use the shadcn `Select` for every choice list; do not render native `<select>` elements. `Input`, `InputGroup`, `SelectTrigger`, and `Button` default to 36px with 14px text on desktop. Use those defaults for form fields and align controls in toolbars and filter rows. `Textarea` matches the input text size and horizontal padding. Use `size="sm"` on select triggers in dense tables where the compact control is needed. Filter selects open below the trigger with `alignItemWithTrigger={false}` on `SelectContent`.

Use the shared `DashboardContent` for page gutters and the persistent header. Anchor the sidebar toggle and breadcrumbs to the main pane's left edge. Connection details keep the Workspace filter on the Connections breadcrumb where applicable. `PageMain` and `PageContent` place 24px between sections, and `PageHeading` uses the shared 24px title. `FieldGroup` spaces fields 20px apart. Keep page-level actions at the default height and use 32px controls for actions inside table rows. Use `DashboardTable` for bordered tables with a muted header and consistent cell padding. Use the same 32px tab strip for in-page tabs and route navigation, keeping links for route changes.

Use semantic theme tokens for both light and dark appearances. The shared theme
provider owns the saved Light, Dark, or System preference and follows live system
changes in System mode. Keep the theme selector available on public and protected
dashboard pages, and apply the preference before hydration to avoid a light flash.

Use the shared `Badge` for compact status labels, tags, and count badges. Use its
semantic color variants for statuses and keep badge labels free of decorative dots.
Filled variants use a transparent border. Use the `outline` variant for a visible border.

Keep reusable primitives in `components/ui/`, forms in `components/forms/`, and product components near the feature they serve. Do not put application components in the primitive directory to bypass its narrow exceptions.

## Icons

Application components use a shared typed `<Icon name="..." />` component and its exported `IconName` type. Its registry uses static named Lucide imports and forwards the appropriate SVG props; adding an application icon means adding a registry entry.

Direct Lucide imports are limited to the registry and generated UI primitives that require them. Custom navigation, blocks, and other application components use `Icon`. Provider logos are distinct visual assets and do not replace the application icon system.

Use the shared `ProviderLogo` for bundled apps, keyed by their bundled Provider ID.
Keep logo assets and their source/license information in `src/assets/providers/`;
serve them with the application instead of fetching a logo service at runtime.
Custom apps and MCP servers use locally bundled generic or category icons.

For Client logos, match the original OAuth client name against the
[theSVG registry](https://github.com/glincker/thesvg/blob/main/docs/cdn-api.md).
Try exact matches first, then the ordered candidates in the
[Client logo aliases](../../packages/services/src/client-logo-aliases.ts).
Fetch and cache the catalog and SVGs on the server. Use initials when none of the
candidates loads.

Use locally bundled category icons for custom bank/data Connections when their
saved label identifies that category. This is presentation, not verified provider
identity. App selection distinguishes available definitions from services that
still need integration work; an unavailable service must not offer a working
connection action. Prefer official hosted MCP recipes compatible with the accepted
transport and authentication profiles before adding new REST projections.

## Tool permissions and credentials

Begin Client consent with collapsed Connection rows labeled with their Workspace
and selected tool count. Provide search in long tool pickers and keep draft
selections when the list is filtered or collapsed. Keep consent and grant dialog
actions visible while the tools scroll. Use the same Connection logos in consent,
the Client access table, and the grant dialog. Let Client Connection Grant tables
scroll with the main pane.

Show effective access beside each tool and keep pending edits separate from
saved Client or Member Connection Grants. Show unavailable tools with their
reason. Token replacements use pinned revisions and keep secret values hidden
after saving. Authentication identifies the saved credential state and
the last observed tools routed through it.
