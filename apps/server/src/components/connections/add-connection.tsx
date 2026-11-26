import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { queryOptions } from "../../queries";
import { Icon } from "../icon";
import { PageContent, PageDescription, PageHeader, PageTitle } from "../page";
import { ProviderLogo } from "../provider-logo";
import { Button, buttonVariants } from "../ui/button";
import { Input } from "../ui/input";
import {
  ConnectionDestination,
  useConnectionRoutes,
  useConnectionWorkspace,
} from "./connection-workspace";
import { UpcomingApps } from "./upcoming-apps";

const choiceClassName =
  "group flex min-w-0 flex-col items-start gap-4 rounded-xl border bg-card p-5 text-left text-sm text-card-foreground shadow-xs transition-all hover:border-primary/40 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const summaries = new Map([
  ["slack", "Connect your Slack account and use the channels you can access."],
  ["gmail", "Search and read messages in your Gmail account."],
  ["calendar", "Find calendars and read upcoming events."],
  ["notion", "Connect pages and workspaces through Notion's official MCP."],
]);

export function AddConnection() {
  const scope = useConnectionWorkspace();
  const routes = useConnectionRoutes();
  const catalogQuery = useQuery(queryOptions.catalog.providerOptions(scope));
  const [search, setSearch] = useState("");
  const providers =
    catalogQuery.data?.providers.filter((provider) => {
      return (
        provider.available &&
        provider.status === "compatible" &&
        `${provider.name} ${provider.summary}`
          .toLowerCase()
          .includes(search.trim().toLowerCase())
      );
    }) ?? [];
  return (
    <PageContent>
      <PageHeader>
        <ConnectionDestination />
        <PageTitle>Add connection</PageTitle>
        <PageDescription>
          Choose an app and connect an account. You can add several accounts for
          the same app.
        </PageDescription>
      </PageHeader>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="relative w-full sm:max-w-md">
          <Icon
            name="search"
            className="absolute left-3 top-3 size-4 text-muted-foreground"
          />
          <Input
            aria-label="Search apps"
            placeholder="Search apps…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="h-10 bg-card pl-9"
          />
        </div>
        <p className="text-xs text-muted-foreground">
          {providers.length} available apps
        </p>
      </div>
      {catalogQuery.isPending && <p role="status">Loading apps…</p>}
      {catalogQuery.error && (
        <div role="alert">
          <p>Apps could not be loaded.</p>
          <Button variant="outline" onClick={() => void catalogQuery.refetch()}>
            Retry
          </Button>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {providers.map((provider) => {
          const setups =
            provider.origin === "bundled"
              ? provider.setups.slice(0, 1)
              : provider.setups;
          return setups.map((setup) => {
            return (
              <Link
                key={`${provider.origin}:${provider.providerId}:${setup.id}`}
                aria-label={`${provider.name}${provider.origin === "bundled" ? "" : " (custom app)"}${setups.length > 1 ? ` · ${setup.id}` : ""}`}
                className={choiceClassName}
                {...routes.app({
                  origin: provider.origin,
                  provider: provider.providerId,
                  setup: setup.id,
                })}
              >
                <span className="flex w-full items-center justify-between">
                  <ProviderLogo
                    providerId={
                      provider.origin === "bundled"
                        ? provider.providerId
                        : undefined
                    }
                    className="size-12"
                  />
                  <Icon
                    name="arrowRight"
                    className="size-4 text-muted-foreground transition-colors group-hover:text-primary"
                  />
                </span>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <span className="block font-semibold">{provider.name}</span>
                  <span className="mt-2 line-clamp-3 block text-xs leading-relaxed text-muted-foreground">
                    {(provider.origin === "bundled" &&
                      summaries.get(provider.providerId)) ||
                      provider.summary}
                  </span>
                </span>
                <span className="flex w-full flex-wrap items-center gap-1.5 border-t pt-3 text-xs text-muted-foreground">
                  <span className="rounded bg-muted px-1.5 py-0.5">
                    {setup.profile === "mcp-http-v1"
                      ? provider.origin === "bundled"
                        ? "Official MCP"
                        : "MCP"
                      : "API tools"}
                  </span>
                  <Icon name="key" className="size-3" />
                  {setup.authentication === "oauth-code"
                    ? "Connect with your account"
                    : setup.authentication === "none"
                      ? "No sign-in required"
                      : "Token or API key"}
                  {provider.origin === "bundled" ? "" : " · Custom app"}
                </span>
              </Link>
            );
          });
        })}
      </div>
      {!catalogQuery.isPending &&
        !catalogQuery.error &&
        providers.length === 0 && (
          <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            No apps match your search. You can connect a custom MCP server
            below.
          </p>
        )}
      <Link
        {...routes.mcp()}
        className="group flex flex-wrap items-center gap-4 rounded-xl border border-dashed bg-card/50 p-5 transition-colors hover:border-primary/40"
      >
        <ProviderLogo />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Add MCP server</span>
          <span className="mt-1 block text-xs text-muted-foreground">
            Connect a custom service with its URL and optional token.
          </span>
        </span>
        <Icon name="arrowRight" className="size-4 text-muted-foreground" />
      </Link>
      <UpcomingApps search={search} />
      {!scope && (
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground">
            Advanced
          </summary>
          <Link
            {...routes.mcp(true)}
            className={buttonVariants({
              variant: "outline",
              className: "mt-3",
            })}
          >
            Advanced connection setup
          </Link>
        </details>
      )}
    </PageContent>
  );
}
