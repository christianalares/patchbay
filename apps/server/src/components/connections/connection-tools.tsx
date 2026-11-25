import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { QueryOutput } from "../../queries";
import { StatusBadge } from "../dashboard/status-badge";
import { Icon } from "../icon";
import { effectLabels } from "../tool-policies/tool-policy-view";
import { buttonVariants } from "../ui/button";
import { Input } from "../ui/input";
import { credentialInventory, toolTitle } from "./credential-inventory";

type Connection = QueryOutput["connections"]["inspect"];

export function ConnectionTools({ connection }: { connection: Connection }) {
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const credentials = credentialInventory(connection);
  const groups = [
    ...credentials.map((credential) => {
      return { ...credential, unavailable: false };
    }),
    {
      id: "unavailable",
      label: "Unavailable tools",
      unavailable: true,
      tools: connection.tools.filter((tool) => !tool.available),
    },
  ].map((group) => {
    return {
      ...group,
      tools: group.tools.filter((tool) => {
        return `${tool.name} ${toolTitle(tool.name)} ${group.label}`
          .toLowerCase()
          .includes(query);
      }),
    };
  });
  const matches = groups.reduce(
    (count, group) => count + group.tools.length,
    0,
  );
  return (
    <section className="space-y-5" aria-label="Available tools">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Tools by credential</h2>
        {connection.adapter === "openapi" && (
          <Link
            className={buttonVariants({ variant: "outline" })}
            to="/connections/$connectionId/import"
            params={{ connectionId: connection.id }}
          >
            Import OpenAPI
          </Link>
        )}
      </div>
      <Input
        aria-label="Search tools"
        placeholder="Search tools or credentials…"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        className="h-10 max-w-md bg-card"
      />
      {groups
        .filter((group) => group.tools.length > 0)
        .map((group) => {
          return (
            <div
              key={group.id}
              className="overflow-hidden rounded-xl border bg-card"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/30 px-5 py-4">
                <h3 className="flex items-center gap-2 font-semibold">
                  <Icon name="key" className="size-4 text-muted-foreground" />
                  {group.label}
                  <span className="ml-1 text-sm font-normal text-muted-foreground">
                    {group.tools.length} tool
                    {group.tools.length === 1 ? "" : "s"}
                  </span>
                </h3>
                {!group.unavailable && (
                  <Link
                    to="/connections/$connectionId/authentication"
                    params={{ connectionId: connection.id }}
                    hash={`credential-${group.id}`}
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    Manage credential →
                  </Link>
                )}
              </div>
              <ul className="divide-y">
                {group.tools.map((tool) => {
                  return (
                    <li
                      key={tool.id}
                      className="flex flex-wrap items-start justify-between gap-3 px-5 py-4"
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="break-words text-sm font-medium">
                          {toolTitle(tool.name)}
                        </p>
                        <code className="block break-all text-xs text-muted-foreground">
                          {tool.name}
                        </code>
                        {!tool.available && (
                          <p className="text-sm text-destructive">
                            {tool.reason}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <StatusBadge
                          tone={
                            tool.classification.value === "unknown"
                              ? "warning"
                              : "info"
                          }
                          dot={false}
                        >
                          {effectLabels[tool.classification.value]}
                        </StatusBadge>
                        <Link
                          to="/connections/$connectionId/tools/$toolId"
                          params={{
                            connectionId: connection.id,
                            toolId: tool.id,
                          }}
                          search={{ groupId: undefined }}
                          className="text-xs text-muted-foreground hover:underline"
                          aria-label={`Review ${tool.name}`}
                        >
                          Review effect
                        </Link>
                      </div>
                      {tool.available && (
                        <span className="rounded-md bg-primary/8 px-2 py-1 text-xs text-primary">
                          Uses {group.label}
                        </span>
                      )}
                      {connection.adapter === "openapi" && (
                        <Link
                          className={buttonVariants({
                            variant: "outline",
                            size: "sm",
                          })}
                          to="/connections/$connectionId/security"
                          params={{ connectionId: connection.id }}
                          search={{ operation: tool.name }}
                        >
                          Choose operation security
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      {matches === 0 && (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          {query
            ? "No tools match your search."
            : "Refresh tools to see what this app can do."}
        </p>
      )}
    </section>
  );
}

export function CredentialSummary({ connection }: { connection: Connection }) {
  const credentials = credentialInventory(connection);
  return (
    <section className="space-y-4" aria-label="Credential routing">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">How this connection works</h2>
        <Link
          to="/connections/$connectionId/authentication"
          params={{ connectionId: connection.id }}
          className="text-sm text-primary hover:underline"
        >
          Manage credentials →
        </Link>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {credentials.map((credential) => {
          return (
            <Link
              key={credential.id}
              to="/connections/$connectionId/authentication"
              params={{ connectionId: connection.id }}
              hash={`credential-${credential.id}`}
              className="flex items-center gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-primary/40"
            >
              <Icon name="key" className="size-5 shrink-0 text-primary" />
              <span className="min-w-0 flex-1">
                <span className="block break-words text-sm font-medium">
                  {credential.label}
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  {credential.tools.length} tools use this credential
                </span>
              </span>
              <Icon
                name="arrowRight"
                className="size-4 shrink-0 text-muted-foreground"
              />
            </Link>
          );
        })}
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        One connection, {credentials.length} credentials. Each tool uses one
        saved credential; Access Groups control who may call it.
      </p>
    </section>
  );
}
