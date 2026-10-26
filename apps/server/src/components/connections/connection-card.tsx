import { Link } from "@tanstack/react-router";
import type { QueryOutput } from "../../queries";
import { Icon } from "../icon";
import { ProviderLogo } from "../provider-logo";

type Connection = QueryOutput["connections"]["list"][number];
export function needsAttention(connection: Connection) {
  return (
    connection.credential.status === "reauth-required" ||
    connection.credentialScopes.some(
      (scope) => scope.credentialStatus === "reauth-required",
    ) ||
    (!connection.credential.configured && connection.credential.type !== "none")
  );
}

export function ConnectionCard({ connection }: { connection: Connection }) {
  const savedCredentials =
    Number(connection.credential.configured) +
    connection.credentialScopes.length;
  const attention = needsAttention(connection);
  return (
    <Link
      aria-label={`Inspect ${connection.name}`}
      to="/connections/$connectionId"
      params={{ connectionId: connection.id }}
      className="group flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card shadow-xs transition-all hover:border-primary/40 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-ring"
    >
      <div className="flex items-start gap-4 p-5">
        <ProviderLogo
          providerId={
            connection.catalog?.applied.origin === "bundled"
              ? connection.catalog.applied.providerId
              : undefined
          }
          name={connection.name}
          className="size-12"
        />
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-base font-semibold tracking-tight">
            {connection.name}
          </h3>
          <p className="mt-1.5 text-xs text-muted-foreground">
            {connection.catalog ? connection.providerName : "Custom MCP server"}
          </p>
        </div>
        <Icon
          name="arrowRight"
          className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
        />
      </div>
      <div className="min-w-0 flex-1 space-y-3 px-5 pb-5">
        <p
          className="truncate text-xs text-muted-foreground"
          title={connection.endpoint}
        >
          {connection.sourceIdentity ?? new URL(connection.endpoint).host}
        </p>
        {connection.credentialScopes.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {[
              "Default token",
              ...connection.credentialScopes.map((scope) => scope.label),
            ].map((label) => {
              return (
                <span
                  key={label}
                  className="flex max-w-full items-center gap-1.5 rounded-md border bg-muted/30 px-2 py-1 text-xs text-muted-foreground"
                >
                  <Icon name="key" className="size-3 shrink-0" />
                  <span className="truncate">{label}</span>
                </span>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            {savedCredentials} saved credential
            {savedCredentials === 1 ? "" : "s"}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/20 px-5 py-3">
        <span
          className={`flex items-center gap-2 text-xs ${attention ? "text-destructive" : "text-muted-foreground"}`}
        >
          <span
            className={`size-1.5 rounded-full ${attention ? "bg-destructive" : "bg-muted-foreground/50"}`}
          />
          {attention
            ? "Authentication needs attention"
            : connection.credential.type === "none"
              ? "No authentication required"
              : "Credentials saved"}
        </span>
        {connection.catalog?.pending && (
          <span className="text-xs font-medium text-primary">
            Update available
          </span>
        )}
      </div>
    </Link>
  );
}
