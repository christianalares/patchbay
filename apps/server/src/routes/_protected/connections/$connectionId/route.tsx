import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { ProviderLogo } from "../../../../components/provider-logo";
import { queryOptions } from "../../../../queries";
export const Route = createFileRoute("/_protected/connections/$connectionId")({
  component: ConnectionLayout,
});
function ConnectionLayout() {
  const { connectionId } = Route.useParams();
  const connection = useQuery(queryOptions.connections.inspect(connectionId));
  return (
    <main className="min-w-0 space-y-7">
      <Link
        to="/connections"
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Connections
      </Link>
      <div className="flex items-center gap-3">
        <ProviderLogo
          name={connection.data?.name}
          providerId={
            connection.data?.catalog?.applied.origin === "bundled"
              ? connection.data.catalog.applied.providerId
              : undefined
          }
        />
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Connection
          </p>
          <p className="mt-2 break-words text-2xl font-semibold">
            {connection.data?.name ?? "Connection"}
          </p>
        </div>
      </div>
      <nav
        aria-label="Connection navigation"
        className="flex flex-wrap gap-1 border-b pb-3"
      >
        {(
          [
            ["/connections/$connectionId", "Overview"],
            ["/connections/$connectionId/authentication", "Authentication"],
            ["/connections/$connectionId/tools", "Tools"],
            ["/connections/$connectionId/settings", "Settings"],
          ] as const
        ).map(([to, label]) => {
          return (
            <Link
              key={to}
              to={to}
              params={{ connectionId }}
              activeOptions={{
                exact: to !== "/connections/$connectionId/tools",
              }}
              activeProps={{
                className: "bg-muted text-foreground",
                "aria-current": "page",
              }}
              className="rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted"
            >
              {label}
            </Link>
          );
        })}
      </nav>
      <Outlet />
    </main>
  );
}
