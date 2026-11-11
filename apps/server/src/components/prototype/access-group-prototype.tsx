import { Icon } from "../icon";
import { ProviderLogo } from "../provider-logo";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { ActivityTable } from "./activity-prototype";
import {
  activity,
  clients,
  connections,
  type DashboardSearch,
  type GroupPolicies,
  getGroup,
  groups,
} from "./dashboard-data";
import {
  AccessBadge,
  ClientLabel,
  CopyButton,
  DraftLink,
  MetricCard,
  PageHeading,
  SectionHeading,
  StatusBadge,
  ToolMeter,
} from "./dashboard-elements";

export function ClientsTable({
  search,
  revoked,
  onRevoke,
  allGroups = false,
}: {
  search: DashboardSearch;
  revoked: Set<string>;
  onRevoke: (id: string) => void;
  allGroups?: boolean;
}) {
  const visibleClients = clients.filter(
    (client) => allGroups || client.group === search.group,
  );
  const showDenied = !allGroups && search.group === "bookkeeping";
  return (
    <div className="prototype-table-surface">
      <Table
        aria-label={allGroups ? "All clients" : "Clients in this Access Group"}
      >
        <TableHeader>
          <TableRow>
            <TableHead>Client</TableHead>
            <TableHead>Status</TableHead>
            {allGroups && <TableHead>Access group</TableHead>}
            <TableHead>Last used</TableHead>
            {!showDenied && <TableHead>Connected</TableHead>}
            <TableHead className="text-right">Calls · 24h</TableHead>
            <TableHead>
              {showDenied ? (
                "Denied · 24h"
              ) : (
                <span className="sr-only">Actions</span>
              )}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {visibleClients.map((client) => {
            const isRevoked = client.revoked || revoked.has(client.id);
            return (
              <TableRow
                key={client.id}
                className={isRevoked ? "text-muted-foreground" : undefined}
              >
                <TableCell>
                  <ClientLabel client={client} />
                </TableCell>
                <TableCell>
                  <StatusBadge tone={isRevoked ? "muted" : "success"}>
                    {isRevoked ? "Revoked" : "Active"}
                  </StatusBadge>
                </TableCell>
                {allGroups && (
                  <TableCell>
                    <DraftLink
                      search={{
                        ...search,
                        view: "groups",
                        group: client.group,
                      }}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      {getGroup(client.group).name}
                    </DraftLink>
                  </TableCell>
                )}
                <TableCell className="text-muted-foreground">
                  {client.lastUsed}
                </TableCell>
                {!showDenied && (
                  <TableCell className="text-muted-foreground">
                    {client.connected}
                  </TableCell>
                )}
                <TableCell className="text-right font-mono">
                  {client.calls || "–"}
                </TableCell>
                <TableCell className="text-right">
                  {showDenied ? (
                    <StatusBadge tone="danger" dot={false}>
                      1 · gmail.search_threads
                    </StatusBadge>
                  ) : isRevoked ? (
                    <span className="text-[11px] text-muted-foreground">
                      {client.revoked ? "Revoked Oct 2" : "Revoked just now"}
                    </span>
                  ) : (
                    <Button
                      variant="outline"
                      className="h-7 px-3 text-xs"
                      onClick={() => onRevoke(client.id)}
                      aria-label={`Revoke ${client.name}`}
                    >
                      Revoke
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

export function ConnectionsTable({
  search,
  policies,
  allConnections = false,
}: {
  search: DashboardSearch;
  policies: GroupPolicies;
  allConnections?: boolean;
}) {
  const orderedConnections =
    search.group === "bookkeeping" && !allConnections
      ? [connections[2], connections[0], connections[1]]
      : connections;
  return (
    <div className="prototype-table-surface">
      <Table
        aria-label={allConnections ? "Connections" : "Connected apps"}
        className="prototype-connections-table"
      >
        <TableHeader>
          <TableRow>
            <TableHead>App</TableHead>
            <TableHead>{allConnections ? "Status" : "Access"}</TableHead>
            <TableHead>Tools enabled</TableHead>
            <TableHead>
              {search.group === "bookkeeping" && !allConnections
                ? "Allowed tools"
                : "Blocked tools"}
            </TableHead>
            <TableHead>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {orderedConnections.map((connection) => {
            const policy = policies[search.group][connection.id];
            const noAccess = policy.mode === "No access" && !allConnections;
            return (
              <TableRow key={connection.id} data-no-access={noAccess}>
                <TableCell>
                  <span className="flex items-center gap-2.5">
                    <ProviderLogo
                      providerId={connection.providerId}
                      name={connection.name}
                      className="size-7 rounded-lg border-0 bg-muted [&_img]:size-4 [&_svg]:size-4"
                    />
                    <span>
                      <span className="block">{connection.name}</span>
                      <span className="mt-0.5 block text-[11px] text-muted-foreground">
                        {connection.category}
                        {!noAccess && ` · ${connection.tools.length} tools`}
                      </span>
                    </span>
                  </span>
                </TableCell>
                <TableCell>
                  {allConnections ? (
                    <StatusBadge>Connected</StatusBadge>
                  ) : (
                    <AccessBadge mode={policy.mode} />
                  )}
                </TableCell>
                <TableCell>
                  {noAccess ? (
                    <span className="text-muted-foreground">–</span>
                  ) : (
                    <ToolMeter
                      tools={connection.tools}
                      allowed={policy.allowed.length}
                      blocked={policy.blocked.length}
                    />
                  )}
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  {noAccess ? (
                    "Not connected to this group"
                  ) : search.group === "bookkeeping" && !allConnections ? (
                    <span className="font-mono">
                      {policy.allowed.join(", ")}
                    </span>
                  ) : policy.blocked.length ? (
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <span className="font-mono">
                        {policy.blocked.join(", ")}
                      </span>
                      <StatusBadge tone="danger" dot={false}>
                        blocked
                      </StatusBadge>
                    </span>
                  ) : (
                    "–"
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <DraftLink
                    search={{ ...search, view: "policy", app: connection.id }}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground hover:text-foreground"
                    aria-label={`Edit ${connection.name} policy`}
                  >
                    {noAccess ? "Connect" : "Edit policy"}
                    <Icon name="chevronRight" className="size-3" />
                  </DraftLink>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function GroupOverview({
  search,
  policies,
  revoked,
  onRevoke,
}: {
  search: DashboardSearch;
  policies: GroupPolicies;
  revoked: Set<string>;
  onRevoke: (id: string) => void;
}) {
  const group = getGroup(search.group);
  const calls = activity.filter((item) => item.group === search.group);
  const policiesForGroup = Object.values(policies[search.group]);
  const enabled = policiesForGroup.reduce(
    (total, policy) => total + policy.allowed.length,
    0,
  );
  const blocked = policiesForGroup.reduce(
    (total, policy) => total + policy.blocked.length,
    0,
  );
  const endpoint = `http://127.0.0.1:3000/mcp/${group.endpoint}`;

  return (
    <div className="space-y-6">
      {search.group !== "bookkeeping" && (
        <div className="prototype-metrics-grid">
          <MetricCard label="MCP endpoint">
            <span
              className="min-w-0 flex-1 truncate font-mono text-xs"
              title={endpoint}
            >
              {endpoint}
            </span>
            <CopyButton value={endpoint} />
          </MetricCard>
          <MetricCard label="Tools exposed">
            <strong className="prototype-metric-value">{enabled}</strong>
            <span className="text-xs text-muted-foreground">
              of 17 · {blocked} blocked
            </span>
          </MetricCard>
          <MetricCard label="Calls · 24h">
            <strong className="prototype-metric-value">{group.calls}</strong>
            <StatusBadge tone="danger" dot={false}>
              {group.denied} denied
            </StatusBadge>
            <StatusBadge tone="warning" dot={false}>
              {group.errors} {group.errors === 1 ? "error" : "errors"}
            </StatusBadge>
          </MetricCard>
        </div>
      )}
      <section>
        {search.group !== "bookkeeping" && (
          <SectionHeading
            title="Connected apps"
            description="What clients in this group can reach."
          />
        )}
        <ConnectionsTable search={search} policies={policies} />
      </section>
      <section>
        <SectionHeading
          title="Clients"
          description="Devices and agents enrolled with this group’s password."
        />
        <ClientsTable search={search} revoked={revoked} onRevoke={onRevoke} />
      </section>
      {search.group === "bookkeeping" ? (
        <section>
          <SectionHeading
            title="Recent calls"
            description="Last activity from clients in this group."
          />
          <ActivityTable calls={calls} />
        </section>
      ) : (
        <section>
          <SectionHeading title="Other groups" />
          <div className="prototype-metrics-grid">
            {groups
              .filter((item) => item.id !== search.group)
              .map((other) => {
                const apps = connections.filter((connection) => {
                  return policies[other.id][connection.id].mode !== "No access";
                });
                return (
                  <Card key={other.id} className="prototype-other-group">
                    <CardContent>
                      <DraftLink
                        search={{ ...search, group: other.id, view: "groups" }}
                        className="mb-2 block text-xs text-muted-foreground hover:text-foreground"
                      >
                        {other.name}
                        <Icon
                          name="arrowRight"
                          className="ml-1.5 inline size-3"
                        />
                      </DraftLink>
                      <div className="flex flex-wrap items-center gap-2">
                        {apps.map((connection) => {
                          return (
                            <StatusBadge
                              key={connection.id}
                              tone={
                                other.id === "bookkeeping" ? "warning" : "info"
                              }
                              dot={false}
                            >
                              {connection.name}
                              {other.id === "bookkeeping" &&
                                ` · ${policies[other.id][connection.id].allowed.length} selected tools`}
                            </StatusBadge>
                          );
                        })}
                        <span className="ml-auto text-[11px] text-muted-foreground">
                          1 client ·{" "}
                          {other.id === "bookkeeping" ? "Grok Bot" : "Raycast"}
                        </span>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            <Card className="prototype-other-group">
              <CardContent>
                <p className="mb-2 text-xs text-muted-foreground">
                  Policy default
                </p>
                <p className="text-xs text-muted-foreground">
                  Access follows the selected mode. Explicit blocks always win.
                </p>
              </CardContent>
            </Card>
          </div>
        </section>
      )}
    </div>
  );
}

export function AccessGroupPrototype({
  search,
  policies,
  revoked,
  onRevoke,
  onGroupChange,
}: {
  search: DashboardSearch;
  policies: GroupPolicies;
  revoked: Set<string>;
  onRevoke: (id: string) => void;
  onGroupChange: (group: DashboardSearch["group"]) => void;
}) {
  const group = getGroup(search.group);
  return (
    <>
      <PageHeading
        title={group.name}
        description={group.description}
        section="Access groups"
        active
        actions={
          <>
            <Button
              nativeButton={false}
              variant="outline"
              className="prototype-button"
              render={<DraftLink search={{ ...search, view: "enrollment" }} />}
            >
              <Icon name="key" />
              Enrollment password
            </Button>
            <Button
              nativeButton={false}
              className="prototype-button prototype-primary-button"
              render={
                <DraftLink
                  search={{
                    ...search,
                    view: "policy",
                    app: search.group === "bookkeeping" ? "gmail" : "bank-data",
                  }}
                />
              }
            >
              <Icon name="plus" />
              Connect app
            </Button>
          </>
        }
      />
      <Tabs
        value={search.group}
        onValueChange={(value) => {
          if (
            value === "personal" ||
            value === "read-only" ||
            value === "bookkeeping"
          ) {
            onGroupChange(value);
          }
        }}
        className="prototype-group-tabs"
      >
        <TabsList variant="line" aria-label="Access groups">
          {groups.map((item) => {
            const count = clients.filter((client) => {
              return (
                client.group === item.id &&
                !client.revoked &&
                !revoked.has(client.id)
              );
            }).length;
            return (
              <TabsTrigger key={item.id} value={item.id}>
                {item.name}
                <span className="prototype-tab-count">{count}</span>
              </TabsTrigger>
            );
          })}
        </TabsList>
        {groups.map((item) => {
          return (
            <TabsContent key={item.id} value={item.id}>
              <GroupOverview
                search={{ ...search, group: item.id }}
                policies={policies}
                revoked={revoked}
                onRevoke={onRevoke}
              />
            </TabsContent>
          );
        })}
      </Tabs>
    </>
  );
}
