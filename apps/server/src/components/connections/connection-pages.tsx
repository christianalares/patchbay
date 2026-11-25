import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { type QueryOutput, queryOptions } from "../../queries";
import { PageContent, PageDescription, PageHeader, PageTitle } from "../page";
import { buttonVariants } from "../ui/button";
import { ConnectionCheck } from "./connection-check";
import { ConnectionEditor } from "./connection-editor";
import { CredentialScopes } from "./credential-scopes";
import { OpenapiImporter } from "./openapi-importer";
import { OpenapiSecurityEditor } from "./openapi-security-editor";
import { SlackBrowserSetup } from "./slack-browser-setup";
import { UpstreamOAuthManager } from "./upstream-oauth-manager";

type Connection = QueryOutput["connections"]["inspect"];

export function ConnectionEditPage({
  id,
  view,
  operationKey = "",
}: {
  id: string;
  view: "settings" | "token" | "import" | "security";
  operationKey?: string;
}) {
  const query = useQuery(queryOptions.connections.inspect(id));
  if (query.error && !query.data) {
    return <p role="alert">{query.error.message}</p>;
  }
  if (!query.data) {
    return <p role="status">Loading Connection…</p>;
  }
  return (
    <>
      {query.error && (
        <p role="alert">
          Refresh failed: {query.error.message} Your draft is retained.
        </p>
      )}
      <ConnectionEditSnapshot
        key={`${id}:${view}:${operationKey}`}
        connection={query.data}
        view={view}
        operationKey={operationKey}
      />
    </>
  );
}

function ConnectionEditSnapshot({
  connection: initial,
  view,
  operationKey,
}: {
  connection: Connection;
  view: "settings" | "token" | "import" | "security";
  operationKey: string;
}) {
  // Keep the revision that the Owner opened. A background refresh must not
  // silently authorize a stale draft against newer settings.
  const [connection] = useState(initial);
  if (connection.adapter === "slack-browser" && view !== "settings") {
    return <SlackBrowserSetup connection={connection} />;
  }
  if (view === "import") {
    return <OpenapiImporter connection={connection} />;
  }
  if (view === "security") {
    return (
      <OpenapiSecurityEditor
        connection={connection}
        operationKey={operationKey}
      />
    );
  }
  return (
    <ConnectionEditor
      connection={connection}
      simple={connection.adapter === "remote-mcp"}
      tokenOnly={view === "token"}
    />
  );
}

export function ConnectionAuthentication({
  id,
  attemptId = "",
  authorizationError,
}: {
  id: string;
  attemptId?: string;
  authorizationError?: string;
}) {
  const query = useQuery(queryOptions.connections.inspect(id));
  const connection = query.data;
  if (query.error && !query.data) {
    return <p role="alert">{query.error.message}</p>;
  }
  if (!connection) {
    return <p role="status">Loading authentication…</p>;
  }
  if (connection.credential.type === "oauth") {
    return (
      <UpstreamOAuthManager
        id={id}
        attemptId={attemptId}
        authorizationError={authorizationError ?? ""}
      />
    );
  }
  if (connection.adapter === "slack-browser") {
    return <SlackBrowserSetup connection={connection} />;
  }
  return (
    <PageContent>
      <PageHeader>
        <PageTitle>Authentication</PageTitle>
        <PageDescription>
          Manage the tokens this connection uses and see which tools use each
          one. Consumer permissions are managed separately in Access Groups.
        </PageDescription>
      </PageHeader>
      {(connection.catalog ||
        connection.adapter !== "remote-mcp" ||
        !["bearer", "header"].includes(connection.credential.type)) && (
        <ConnectionCheck id={id} showAuthenticationLink={false} />
      )}
      {connection.credential.type === "none" && (
        <section
          className="space-y-3 rounded-lg border p-5"
          aria-label="Authentication method"
        >
          <h2 className="font-semibold">No authentication</h2>
          <p className="text-sm text-muted-foreground">
            This Connection sends no credentials. Change authentication if the
            server requires it.
          </p>
          <Link
            className={buttonVariants({ variant: "outline" })}
            to="/connections/$connectionId/settings"
            params={{ connectionId: id }}
          >
            Change authentication
          </Link>
        </section>
      )}
      {connection.credential.type !== "none" &&
        (connection.catalog ||
          connection.adapter !== "remote-mcp" ||
          !["bearer", "header"].includes(connection.credential.type)) && (
          <section
            className="space-y-3 rounded-lg border p-5"
            aria-label="Primary credential"
          >
            <h2 className="font-semibold">Primary credential</h2>
            <p className="text-sm">
              {connection.credential.type} ·{" "}
              {connection.credential.configured ? "Saved" : "Not configured"}
            </p>
            <p className="text-sm text-muted-foreground">
              {connection.credential.status === "reauth-required"
                ? "The app rejected this credential. Replace it, then refresh tools."
                : "Saved credentials stay hidden. Update the token to replace it."}
            </p>
            {["bearer", "header"].includes(connection.credential.type) && (
              <Link
                className={buttonVariants({ variant: "outline" })}
                to="/connections/$connectionId/token"
                params={{ connectionId: id }}
              >
                Update token
              </Link>
            )}
          </section>
        )}
      {!connection.catalog &&
        connection.adapter === "remote-mcp" &&
        ["bearer", "header"].includes(connection.credential.type) && (
          <>
            <CredentialScopes connection={connection} />
            <ConnectionCheck id={id} showAuthenticationLink={false} />
          </>
        )}
    </PageContent>
  );
}
