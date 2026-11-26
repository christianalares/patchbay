import { useQuery } from "@tanstack/react-query";
import { Link, Outlet } from "@tanstack/react-router";
import { useContext } from "react";
import { alerts } from "../../overlays";
import { type QueryOutput, queryOptions } from "../../queries";
import { ConnectionCheck } from "../connections/connection-check";
import { ConnectionEditor } from "../connections/connection-editor";
import {
  ConnectionDestination,
  ConnectionWorkspaceContext,
  useConnectionRoutes,
  useConnectionWorkspace,
} from "../connections/connection-workspace";
import { UpstreamOAuthManager } from "../connections/upstream-oauth-manager";
import { QueryError } from "../dashboard/query-state";
import { PageContent, PageHeader, PageTitle } from "../page";
import { Button, buttonVariants } from "../ui/button";

export function canManageConnections(
  workspace: QueryOutput["workspaces"]["inspect"],
) {
  return (
    workspace.kind === "personal" ||
    workspace.role === "owner" ||
    workspace.role === "admin"
  );
}

export function WorkspaceConnections() {
  const destination = useContext(ConnectionWorkspaceContext);
  const scope = useConnectionWorkspace();
  const routes = useConnectionRoutes();
  const query = useQuery(queryOptions.connections.list(scope));

  return (
    <main>
      <PageContent>
        <PageHeader>
          <ConnectionDestination />
          <PageTitle>Connections</PageTitle>
        </PageHeader>
        {destination?.manage && (
          <Link {...routes.add()} className={buttonVariants()}>
            Add Connection
          </Link>
        )}
        {query.error ? (
          <QueryError
            title="Connections could not be loaded"
            message={query.error.message}
            onRetry={() => void query.refetch()}
          />
        ) : query.isPending ? (
          <p role="status">Loading Connections…</p>
        ) : query.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No Connections in this Workspace yet.
          </p>
        ) : (
          <ul className="divide-y rounded-lg border bg-card">
            {query.data.map((connection) => {
              return (
                <li key={connection.id}>
                  <Link
                    {...routes.details(connection.id)}
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted"
                  >
                    <span className="font-medium">{connection.name}</span>
                    <span className="text-sm text-muted-foreground">
                      {connection.providerName}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </PageContent>
    </main>
  );
}

export function WorkspaceConnectionLayout({ id }: { id: string }) {
  const destination = useContext(ConnectionWorkspaceContext);
  const scope = useConnectionWorkspace();
  const routes = useConnectionRoutes();
  const query = useQuery(queryOptions.connections.inspect(id, scope));

  return (
    <main className="space-y-6">
      <Link
        {...routes.list()}
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Connections
      </Link>
      {query.error ? (
        <QueryError
          title="Connection unavailable"
          message={query.error.message}
          onRetry={() => void query.refetch()}
        />
      ) : query.isPending ? (
        <p role="status">Loading Connection…</p>
      ) : (
        <>
          <div className="space-y-2">
            <ConnectionDestination />
            <h1 className="text-2xl font-semibold">{query.data.name}</h1>
            <nav
              aria-label="Connection"
              className="flex flex-wrap gap-4 border-b pb-2 text-sm"
            >
              <Link
                {...routes.details(id)}
                activeOptions={{ exact: true }}
                activeProps={{ className: "font-semibold" }}
              >
                Overview
              </Link>
              {scope && (
                <Link
                  to="/workspaces/$workspaceId/connections/$connectionId/tools"
                  params={{ workspaceId: scope.workspaceId, connectionId: id }}
                  activeProps={{ className: "font-semibold" }}
                >
                  Tools
                </Link>
              )}
              {destination?.manage && (
                <>
                  <Link
                    {...routes.authentication(id)}
                    activeProps={{ className: "font-semibold" }}
                  >
                    Authentication
                  </Link>
                  <Link
                    to="/workspaces/$workspaceId/connections/$connectionId/settings"
                    params={{
                      workspaceId: destination.workspaceId,
                      connectionId: id,
                    }}
                    activeProps={{ className: "font-semibold" }}
                  >
                    Settings
                  </Link>
                </>
              )}
            </nav>
          </div>
          <Outlet />
        </>
      )}
    </main>
  );
}

export function WorkspaceConnectionOverview({ id }: { id: string }) {
  const destination = useContext(ConnectionWorkspaceContext);
  return destination?.manage ? (
    <ConnectionCheck id={id} showAuthenticationLink={false} />
  ) : (
    <p className="text-sm text-muted-foreground">
      Workspace Owners and Admins manage this Connection.
    </p>
  );
}

export function WorkspaceConnectionTools({ id }: { id: string }) {
  const scope = useConnectionWorkspace();
  const query = useQuery(queryOptions.connections.inspect(id, scope));
  if (query.error || !query.data) {
    return null;
  }
  const { tools } = query.data;
  return (
    <section aria-label="Observed tools" className="space-y-2">
      <h2 className="font-semibold">Observed tools</h2>
      {tools.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No tools have been observed for this Connection.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {tools.map((tool) => {
            return (
              <li className="space-y-1 px-4 py-2 text-sm" key={tool.name}>
                <p className="font-medium">{tool.name}</p>
                {!tool.available && (
                  <p className="text-muted-foreground">
                    {tool.reason || "Unavailable"}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function WorkspaceConnectionAuthentication({
  id,
  attemptId,
  startFailed,
}: {
  id: string;
  attemptId?: string;
  startFailed?: boolean;
}) {
  const scope = useConnectionWorkspace();
  const query = useQuery(queryOptions.connections.inspect(id, scope));
  if (query.error || !query.data) {
    return null;
  }
  const connection = query.data;
  if (connection.credential.type === "oauth") {
    return (
      <UpstreamOAuthManager
        id={id}
        attemptId={attemptId ?? ""}
        authorizationError={
          startFailed
            ? "Connection saved. Sign-in could not start. Try signing in again."
            : ""
        }
      />
    );
  }
  if (connection.credential.type === "none") {
    return (
      <p className="text-sm text-muted-foreground">
        This Connection has no saved credentials.
      </p>
    );
  }
  return (
    <ConnectionEditor
      key={connection.revision}
      connection={connection}
      tokenOnly
    />
  );
}

export function WorkspaceConnectionSettings({ id }: { id: string }) {
  const scope = useConnectionWorkspace();
  const query = useQuery(queryOptions.connections.inspect(id, scope));
  if (query.error || !query.data || !scope) {
    return null;
  }
  const connection = query.data;
  return (
    <div className="space-y-6">
      <ConnectionEditor key={connection.revision} connection={connection} />
      <Button
        variant="destructive"
        onClick={() =>
          alerts.pushModal("removeConnection", { connection, scope })
        }
      >
        Remove Connection
      </Button>
    </div>
  );
}
