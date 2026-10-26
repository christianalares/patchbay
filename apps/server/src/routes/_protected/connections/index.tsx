import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import {
  ConnectionCard,
  needsAttention,
} from "../../../components/connections/connection-card";
import { Icon } from "../../../components/icon";
import { Button, buttonVariants } from "../../../components/ui/button";
import { Card, CardContent } from "../../../components/ui/card";
import { Input } from "../../../components/ui/input";
import { queryOptions } from "../../../queries";

export const Route = createFileRoute("/_protected/connections/")({
  validateSearch: z.object({
    upstreamAttempt: z.uuid().optional(),
    catalogUpdate: z.uuid().optional(),
    connection: z.uuid().optional(),
  }),
  beforeLoad: ({ search }) => {
    if (search.connection) {
      if (search.catalogUpdate) {
        throw redirect({
          to: "/connections/$connectionId/update",
          params: { connectionId: search.connection },
          search: {
            catalogUpdate: search.catalogUpdate,
            upstreamAttempt: search.upstreamAttempt,
          },
          replace: true,
        });
      }
      throw redirect({
        to: "/connections/$connectionId/authentication",
        params: { connectionId: search.connection },
        search: { upstreamAttempt: search.upstreamAttempt },
        replace: true,
      });
    }
  },
  component: Connections,
});
function Connections() {
  const connections = useQuery(queryOptions.connections.list());
  const [search, setSearch] = useState("");
  const [attentionOnly, setAttentionOnly] = useState(false);
  const all = connections.data ?? [];
  const attentionCount = all.filter(needsAttention).length;
  const visible = all.filter((connection) => {
    return (
      (!attentionOnly || needsAttention(connection)) &&
      `${connection.name} ${connection.providerName} ${connection.sourceIdentity ?? ""} ${connection.credentialScopes.map((scope) => scope.label).join(" ")}`
        .toLowerCase()
        .includes(search.trim().toLowerCase())
    );
  });
  const groups = new Map<string, typeof visible>();
  for (const connection of visible) {
    const name = connection.catalog ? connection.providerName : "MCP servers";
    const items = groups.get(name) ?? [];
    items.push(connection);
    groups.set(name, items);
  }
  return (
    <main className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-widest text-primary">
            Your workspace
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">Connections</h1>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground">
            Your apps, accounts and tools, together in one place.
          </p>
        </div>
        <Link
          className={buttonVariants({
            size: "lg",
            className: "h-10 gap-2 px-4 text-sm shadow-xs",
          })}
          to="/connections/new"
        >
          <Icon name="plus" />
          Add Connection
        </Link>
      </div>
      {connections.isPending && <p role="status">Loading Connections…</p>}
      {connections.error && (
        <div role="alert">
          {connections.error.message}{" "}
          <Button variant="outline" onClick={() => void connections.refetch()}>
            Retry
          </Button>
        </div>
      )}
      {all.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full sm:max-w-sm">
            <Icon
              name="search"
              className="absolute left-3 top-3 size-4 text-muted-foreground"
            />
            <Input
              aria-label="Search connections"
              placeholder="Search connections or credentials…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="h-10 bg-card pl-9"
            />
          </div>
          <div className="flex gap-1 rounded-lg border bg-card p-1">
            <Button
              size="sm"
              variant={attentionOnly ? "ghost" : "secondary"}
              aria-pressed={!attentionOnly}
              onClick={() => setAttentionOnly(false)}
            >
              All{" "}
              <span className="ml-1 text-muted-foreground">{all.length}</span>
            </Button>
            <Button
              size="sm"
              variant={attentionOnly ? "secondary" : "ghost"}
              aria-pressed={attentionOnly}
              onClick={() => setAttentionOnly(true)}
            >
              Needs attention{" "}
              <span className="ml-1 text-muted-foreground">
                {attentionCount}
              </span>
            </Button>
          </div>
        </div>
      )}
      {connections.data && all.length === 0 && (
        <Card>
          <CardContent>
            <h2 className="font-medium">No Connections yet</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Connect an app or add your own MCP server.
            </p>
          </CardContent>
        </Card>
      )}
      {[...groups].map(([provider, items]) => {
        return (
          <section
            key={provider}
            className="space-y-3"
            aria-label={`${provider} connections`}
          >
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold">{provider}</h2>
              <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                {items.length}
              </span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((connection) => (
                <ConnectionCard key={connection.id} connection={connection} />
              ))}
            </div>
          </section>
        );
      })}
      {all.length > 0 && visible.length === 0 && (
        <p className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          No connections match these filters.
        </p>
      )}
    </main>
  );
}
