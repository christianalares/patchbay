import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { queryOptions } from "../../queries";
import { Icon } from "../icon";
import { PageContent, PageDescription, PageHeader, PageTitle } from "../page";
import { ProviderLogo } from "../provider-logo";
import { Button, buttonVariants } from "../ui/button";

const choiceClassName =
  "group flex min-w-0 flex-col items-start gap-4 rounded-xl border bg-card p-5 text-left text-sm text-card-foreground shadow-xs transition-colors hover:border-primary/40 hover:bg-accent/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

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
                  <span className="flex w-full items-center justify-between">
                    <ProviderLogo
                      providerId={
                        provider.origin === "bundled"
                          ? provider.providerId
                          : undefined
                      }
                    />
                    <Icon
                      name="arrowRight"
                      className="size-4 text-muted-foreground transition-colors group-hover:text-primary"
                    />
                  </span>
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
                </Link>
              );
            });
          })}
        <Link to="/connections/new/mcp" className={choiceClassName}>
          <span className="flex w-full items-center justify-between">
            <ProviderLogo />
            <Icon name="plus" className="size-4 text-muted-foreground" />
          </span>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            <span className="block font-medium">Add MCP server</span>
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              Server URL and optional authentication header
            </span>
          </span>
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
