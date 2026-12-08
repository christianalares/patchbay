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
roles that can issue invitations. When membership administration is supported,
Workspace Owners can switch existing Members and Admins between those two roles
in the roster. Management actions follow the actor's current role and the
installation's capabilities. Clients shows the signed-in User's OAuth
authorizations for interactive apps and unattended automations. Collaborative Activity shows the most recent 250 provider
tool call results from the current server process, with workspace-wide visibility
for owners and admins and personal call visibility for members. The Activity table
opens newest first with Client logos and an initials fallback. Caller, IP address,
User-Agent, duration, and application error codes are available through the
Columns menu and call details. The call volume chart bins the two hours ending
at the latest call's ten-minute boundary in UTC, using the loaded Activity data.

The Owner dashboard follows Connections, Access Groups, Clients, and Activity. Clients
lists Client Authorizations across Access Groups, not human accounts. Connections
lists saved apps and MCP servers; Add connection offers the available apps and a
separate Add MCP server form for a URL and optional authentication header or
token. Keep protocol and internal-network controls in advanced settings. Provider
Catalog administration and source configuration belong to the CLI; the old
`/catalog` dashboard URL redirects to Connections.

Use linked pages for app selection, connection setup, and a Connection's
Overview, Authentication, Tools, and Settings. Authentication names each
Credential Scope and its Owner-declared common source; different source accounts
remain separate Connections. The Tools page identifies the credential selected
for each observed tool. Keep saved configuration, last observed definitions, and
a successful live refresh distinct; neither a saved token nor a tool count proves
current connectivity. Failed checks offer authentication/settings recovery.

Access Group creation, inspection, renaming, and per-Connection tool policy use
pages with direct links and a route back to the group. Prefer visible choices for
everyday authentication and access modes. Preserve upstream OAuth return links,
including returns from an already-open provider update, when routing onto pages.
Ordinary background refresh failures retain mounted drafts and their original
revision; background success must not silently give a draft newer authority.
Reset input and navigate only after confirmed success or an explicit Owner action.

An Access Group leads with its connections and permissions, followed by its MCP
URL, Enrollment Password, and connected clients. Explain that the password is
entered during client OAuth enrollment. Show and copy the configured consumer resource URL even when the Owner opens the dashboard through another address. Keep technical IDs in expandable details.
Activity is a compact call log with optional filters and expandable diagnostics.
Settings leads with email/password management, with CLI, client-registration, and
backup controls collapsed. Required recovery actions remain visible.

Use **Email** for the Owner's login field. The shared contracts and persisted
identifier remain unchanged. Provide direct token replacement for static app
credentials and client ID/secret fields for bundled Google app setup; raw OAuth
configuration belongs in advanced setup.

Built-in apps offer their primary setup in Add connection. Notion's primary
setup uses hosted MCP with dynamic registration: Continue to Notion opens browser
consent without a pasted token or app credentials. A failed start keeps the saved
Connection and offers sign-in again. Existing manual token Connections retain
their applied setup; alternate manual recipes remain available through the CLI
or an explicitly imported custom app.

Slack defaults to the browser-only user OAuth flow in the
[Slack Web API contract](../design/slack-web-api-contract.md). A deployment-configured
Slack app takes users directly to the Slack sign-in step. For operator registration,
show the callback,
user-only app manifest and Client ID form for first setup, without a client secret
for PKCE apps. Reuse the installation OAuth App Registration for subsequent
workspace Connections. Manage its Client ID on the Slack app setup page linked
from the Slack group in Connections and each Slack authentication page; keep
provider-specific configuration out of general Settings. Add connection remains
the app picker, with no separate Apps menu or Enable step. Subsequent Slack
Connections with a saved registration open provider authorization directly after
creation; first setup collects the Client ID within the Connection flow. Apps
without shared setup continue directly to their existing authentication flow.
Keep the browser-session and hosted MCP setups as explicit alternatives; hosted
MCP retains its client ID/secret form. Channel access follows Slack permissions;
Access Groups select tools.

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
Owner label identifies that category. This is presentation, not verified provider
identity. App selection distinguishes available definitions from services that
still need integration work; an unavailable service must not offer a working
connection action. Prefer official hosted MCP recipes compatible with the accepted
transport and authentication profiles before adding new REST projections.

## Tool permissions

Begin Client consent with collapsed Connection rows labeled with their Workspace
and selected tool count. Provide search in long tool pickers and keep draft
selections when the list is filtered or collapsed. Keep consent and grant dialog
actions visible while the tools scroll. Use the same Connection logos in consent,
the Client access table, and the grant dialog.

Per-Connection Access Group policy uses a compact table with the saved effective
access and its reason beside each tool's reviewed effect. Show pending edits
separately from saved authority. Individual inclusion controls appear in Selected
tools; blocks apply in every mode, and inactive saved selections stay visible.
Row-selection checkboxes support explicitly scoped bulk actions, not grants.
Search, effect/access filters and summaries describe the observed inventory.

Review tool effects on the Connection's Tools pages and explain that classification
applies across all Access Groups using that Connection. Keep provider hints
separate from Owner review; the [tool policy contract](../design/tool-policy-contract.md)
remains authoritative. Preserve draft revisions on background refresh and failed
saves; reset only after explicit refresh/discard or confirmed success.

## Credential clarity

Authentication shows each static MCP Credential Scope as a separate card, including
the default credential, its saved/rejected state and the exact tools currently
routed through it. Show the shared declared source once. Counts and lists describe
the last observed routing, not all authority possessed by the provider token.
Explain duplicate-tool precedence without inferring access from credential labels.
The Tools page groups tools by the same credential and preserves unavailable tools
and their reasons. Access Groups continue to control consumer permissions separately.

Adding, replacing and consolidating credentials use addressable pages with pinned
revisions and retained failed drafts. Removal uses a short confirmation describing
affected tools; token values stay hidden after saving.

## Forms

Use TanStack Form in dedicated `components/forms/<name>-form.tsx` components; growing forms may have their own folder and entry point. Do not manage ordinary form fields and validation with ad hoc `useState` code.

Forms own fields, validation presentation, and form-level errors. The container owns mutation state, defaults, submission effects, and surrounding actions. Pass a stable form ID so a container's footer submit button can target the form without moving fields into the container.

Reuse the browser-safe input validators exposed alongside server functions, derived from the shared service contracts. Select or omit container-supplied fields rather than copying schemas. Derive field input types from the schema's input shape; the server applies authoritative parsing and transforms. Client validation improves feedback and does not replace service validation.

Use the installed TanStack Form validation APIs and the generated field/label/error primitives. Associate labels, errors, invalid state, and descriptions with their controls. Keep pending state visible, avoid duplicate submission, and preserve entered values when a request fails.

## Small dialogs, sheets, and alerts

Core connection/authentication/tools/permissions workflows belong on the pages
above. Edit an individual Client Connection Grant in a dialog from either access table.
Let Client Connection Grant tables scroll with the main pane and cap the tool
list inside the edit dialog.
Reserve other overlays for short confirmations, Enrollment Password proof/reveal,
access reset, and creating and sharing invitations. Avoid stacking a workflow inside an inspector overlay.

Use pushmodal with the compatible Base UI adapter. Maintain separate typed modal, sheet, and alert registries, with their providers mounted once at the application root. Registry keys are camelCase; component files use kebab-case.

Application components open and close overlays through the registries. Avoid inline dialog trees, trigger wrappers, and local open-state flags for application overlays. The registry supplies the matching root wrapper; entries render its content. Generated primitives may retain their own internal primitive composition.

Show the standard top-right close button on dismissible dialogs, including dialogs with a footer dismiss action.

The overlay container owns its mutation and closes after success. A failed submission keeps the overlay and user input available with an actionable error. Page containers follow the same success/error rules and own navigation. Check the selected pushmodal version's wrapper and lifecycle APIs instead of assuming an older reference signature.

## Routes and boundaries

Use nested route directories rather than flat dotted filenames. Use `_public` and `_protected` pathless page layouts with shared layout/guard behavior. Keep API, OAuth protocol, and health endpoints outside page-layout assumptions; each endpoint still enforces its own access rules through the backend boundary.

Follow TanStack's file conventions for `route.tsx`, `index.tsx`, `$param` segments, and catch-all routes. Use `.tsx` where JSX is present and `.ts` otherwise. Do not manually edit generated route trees.

Keep the dashboard shell and navigation usable when a page operation fails. Place loading/error boundaries around the data they govern, and never leave protected content accessible after an authorization failure. The shared query/mutation authorization handler clears protected state and returns to login; ordinary recoverable refetch failures may retain cached content and drafts.
