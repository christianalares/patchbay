import { ProviderLogo } from "../provider-logo";

const apps = [
  {
    id: "vercel",
    name: "Vercel",
    status: "Approved OAuth client required",
    detail: "Vercel's hosted MCP restricts which clients can connect.",
    url: "https://vercel.com/docs/mcp/vercel-mcp",
  },
  {
    id: "trigger",
    name: "Trigger.dev",
    status: "Local MCP support needed",
    detail: "Its documented MCP runs as a local CLI process.",
    url: "https://trigger.dev/docs/mcp-introduction",
  },
  {
    id: "slack",
    name: "Slack",
    status: "Additional OAuth support needed",
    detail:
      "An internal Slack app and a compatible OAuth resource flow are required.",
    url: "https://docs.slack.dev/ai/slack-mcp-server/",
  },
  {
    id: "google-drive",
    name: "Google Drive",
    status: "Workspace preview requirements",
    detail:
      "Google's native MCP is in the Workspace Developer Preview program.",
    url: "https://developers.google.com/workspace/preview",
  },
  {
    id: "outlook",
    name: "Outlook",
    status: "Integration review pending",
    detail:
      "A supported native MCP and account setup still need to be established.",
  },
  {
    id: "x",
    name: "X",
    status: "Integration review pending",
    detail:
      "A supported native MCP and account setup still need to be established.",
  },
];

export function UpcomingApps({ search }: { search: string }) {
  const matches = apps.filter((app) =>
    `${app.name} ${app.status}`
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  if (matches.length === 0) {
    return null;
  }
  return (
    <section
      className="space-y-4 border-t pt-6"
      aria-label="Services needing more setup"
    >
      <div className="space-y-2">
        <h2 className="text-lg font-semibold">More services</h2>
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          These services need additional integration work before they can be
          connected here. We prioritize official hosted MCP servers.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {matches.map((app) => {
          return (
            <article
              key={app.id}
              aria-label={`${app.name} availability`}
              className="flex min-w-0 items-start gap-3 rounded-xl border bg-card/50 p-4"
            >
              <ProviderLogo providerId={app.id} />
              <div className="min-w-0 space-y-1.5">
                <h3 className="text-sm font-semibold">{app.name}</h3>
                <p className="text-xs font-medium text-muted-foreground">
                  {app.status}
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {app.detail}
                </p>
                {"url" in app && (
                  <a
                    href={app.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block text-xs text-primary hover:underline"
                  >
                    Provider requirements ↗
                  </a>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
