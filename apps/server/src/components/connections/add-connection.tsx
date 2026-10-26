import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { queryOptions } from "../../queries";
import { Icon } from "../icon";
import { PageContent, PageDescription, PageHeader, PageTitle } from "../page";
import { Button, buttonVariants } from "../ui/button";

const choiceClassName =
  "flex min-w-0 items-center justify-between gap-4 rounded-lg border bg-card p-4 text-left text-sm text-card-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function AddConnection() {
  const catalogQuery = useQuery(queryOptions.catalog.browse());
  return (
    <PageContent>
      <PageHeader>
        <PageTitle>Add connection</PageTitle>
        <PageDescription>
          Choose an app or connect your own MCP server.
        </PageDescription>
      </PageHeader>
      {catalogQuery.isPending && <p role="status">Loading apps…</p>}
      {catalogQuery.error && (
        <div role="alert">
          <p>Apps could not be loaded.</p>
          <Button variant="outline" onClick={() => void catalogQuery.refetch()}>
            Retry
          </Button>
        </div>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,13.5rem),1fr))] gap-3">
        {catalogQuery.data?.providers
          .filter((provider) => {
            return provider.available && provider.status === "compatible";
          })
          .map((provider) => {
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
                  to="/connections/new/app"
                  search={{
                    origin: provider.origin,
                    provider: provider.providerId,
                    setup: setup.id,
                  }}
                >
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    <span className="block font-medium">{provider.name}</span>
                    <span className="mt-1 block text-xs font-normal text-muted-foreground">
                      {setup.authentication === "oauth-code"
                        ? "Connect with your account"
                        : setup.authentication === "none"
                          ? "No sign-in required"
                          : "Connect with a token or API key"}
                      {setups.length > 1 ? ` · ${setup.id}` : ""}
                      {provider.origin === "bundled" ? "" : " · Custom app"}
                    </span>
                  </span>
                  <Icon name="arrowRight" className="size-4 shrink-0" />
                </Link>
              );
            });
          })}
        <Link to="/connections/new/mcp" className={choiceClassName}>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            <span className="block">Add MCP server</span>
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              Server URL and optional authentication header
            </span>
          </span>
          <Icon name="plus" className="size-4 shrink-0" />
        </Link>
      </div>
      <details>
        <summary className="cursor-pointer text-sm text-muted-foreground">
          Advanced
        </summary>
        <Link
          to="/connections/new/mcp"
          search={{ advanced: true }}
          className={buttonVariants({ variant: "outline", className: "mt-3" })}
        >
          Advanced connection setup
        </Link>
      </details>
    </PageContent>
  );
}
