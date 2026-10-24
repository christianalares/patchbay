import { useMutation, useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { mutationOptions } from "../../mutations";
import { modals } from "../../overlays";
import { type QueryOutput, queryOptions } from "../../queries";
import { RecoveryReviewForm } from "../forms/recovery-review-form";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";

type RestoreReport = NonNullable<QueryOutput["backup"]["status"]["repairs"]>;

function Snapshot({ value }: { value: unknown }) {
  return (
    <pre className="max-w-full overflow-x-auto rounded-md bg-muted p-3 text-xs">
      <code>{JSON.stringify(value, null, 2)}</code>
    </pre>
  );
}
function GroupReview({ group }: { group: RestoreReport["groups"][number] }) {
  const groupsQuery = useSuspenseQuery(queryOptions.accessGroups.list());
  const reviewGroupMutation = useMutation(mutationOptions.restore.review());
  const current = groupsQuery.data.find((entry) => entry.id === group.id);
  return (
    <section
      aria-label={`Access Group ${group.name}`}
      className="space-y-4 rounded-md border p-4"
    >
      <h3 className="font-semibold">Access Group {group.name}</h3>
      <p role="status">{group.state}</p>
      <p className="text-sm">Archived grants and tool rules:</p>
      <Snapshot value={group.policy} />
      <p className="text-sm">Current group policy:</p>
      <Snapshot value={current ?? "Group was removed"} />
      <Link to="/access-groups" className="text-sm underline">
        Inspect current tool rules
      </Link>
      {current && group.state === "review-required" && (
        <>
          <RecoveryReviewForm
            id={`group-${group.id}`}
            defaults={{
              currentPassword: "",
              confirm: false,
              minimumSequence: 0,
              providerFloors: "{}",
            }}
            confirmation="I reviewed this group's current policy and the archived snapshot"
            pending={reviewGroupMutation.isPending}
            error={reviewGroupMutation.error?.message}
            onSubmit={({ currentPassword }) => {
              reviewGroupMutation.mutate({
                kind: "group",
                id: group.id,
                revision: current.revision,
                currentPassword,
                confirm: true,
              });
            }}
          />
          <Button
            type="submit"
            form={`group-${group.id}`}
            disabled={reviewGroupMutation.isPending}
          >
            {reviewGroupMutation.isPending
              ? "Reviewing…"
              : "Review group policy"}
          </Button>
        </>
      )}
    </section>
  );
}
function ConnectionReview({
  connection,
}: {
  connection: RestoreReport["connections"][number];
}) {
  const connectionsQuery = useSuspenseQuery(queryOptions.connections.list());
  const reviewConnectionMutation = useMutation(
    mutationOptions.restore.review(),
  );
  const probeConnectionMutation = useMutation(
    mutationOptions.connections.probe(),
  );
  const current = connectionsQuery.data.find(
    (entry) => entry.id === connection.id,
  );
  return (
    <section
      aria-label={`Connection ${connection.name}`}
      className="space-y-4 rounded-md border p-4"
    >
      <h3 className="font-semibold">Connection {connection.name}</h3>
      <p role="status">{connection.state}</p>
      <Snapshot
        value={{
          endpoint: current?.endpoint,
          network: current?.network,
          archivedEndpoint: connection.endpoint,
          archivedNetwork: connection.network,
          account: connection.account,
          resource: connection.resource,
          issuer: connection.issuer,
          appId: connection.appId,
          oauthSetup: connection.oauthSetup,
          oldCallback: connection.oldCallback,
          newCallback: connection.newCallback,
        }}
      />
      <p className="text-sm text-muted-foreground">{connection.coupling}</p>
      <p className="text-sm">
        Confirm the exact endpoint, network, account, resource and OAuth
        application. Stop other copies using the same provider grant; never rely
        on archived token validity.
      </p>
      {current && connection.state === "review-required" && (
        <>
          <RecoveryReviewForm
            id={`connection-${connection.id}`}
            defaults={{
              currentPassword: "",
              confirm: false,
              minimumSequence: 0,
              providerFloors: "{}",
            }}
            confirmation="I verified the exact current binding and the archived provider account and application"
            pending={reviewConnectionMutation.isPending}
            error={reviewConnectionMutation.error?.message}
            onSubmit={({ currentPassword }) => {
              reviewConnectionMutation.mutate({
                kind: "connection",
                id: connection.id,
                revision: current.revision,
                endpoint: current.endpoint,
                network: current.network,
                account: connection.account,
                resource: connection.resource,
                oauthSetup: connection.oauthSetup,
                currentPassword,
                confirm: true,
              });
            }}
          />
          <Button
            type="submit"
            form={`connection-${connection.id}`}
            disabled={reviewConnectionMutation.isPending}
          >
            {reviewConnectionMutation.isPending
              ? "Reviewing…"
              : "Review Connection binding"}
          </Button>
        </>
      )}
      <div className="flex flex-wrap items-center gap-3 pt-2">
        {connection.category === "oauth-fresh-consent" ? (
          <Link
            to="/connections"
            search={{ connection: connection.id }}
            className="text-sm underline"
          >
            Open Connection setup and fresh provider consent
          </Link>
        ) : (
          <Button
            variant="link"
            onClick={() => {
              return modals.pushModal("connectionInspector", {
                id: connection.id,
              });
            }}
          >
            Open Connection setup
          </Button>
        )}
      </div>
      {connection.state === "test-required" && (
        <Button
          disabled={probeConnectionMutation.isPending}
          onClick={() => probeConnectionMutation.mutate({ id: connection.id })}
        >
          {probeConnectionMutation.isPending
            ? "Testing…"
            : "Test reviewed Connection"}
        </Button>
      )}
      {probeConnectionMutation.error && (
        <p role="alert">{probeConnectionMutation.error.message}</p>
      )}
    </section>
  );
}
function CatalogReview({ catalog }: { catalog: RestoreReport["catalog"] }) {
  const catalogQuery = useSuspenseQuery(queryOptions.catalog.browse());
  const reviewCatalogMutation = useMutation(mutationOptions.restore.review());
  const refreshCatalogMutation = useMutation(mutationOptions.catalog.refresh());
  return (
    <section
      aria-label="Catalog trust"
      className="space-y-4 rounded-md border p-4"
    >
      <h3 className="font-semibold">Catalog trust</h3>
      <p role="status">{catalog.state}</p>
      <p className="text-sm">{catalog.uncertainty}</p>
      <Snapshot
        value={{
          source: catalog.source,
          keyFingerprints: catalog.keyIds,
          minimumSequence: catalog.minimumSequence,
          providerFloors: catalog.providerFloors,
        }}
      />
      {catalog.source && catalog.state === "restored-unverified-current" && (
        <>
          <RecoveryReviewForm
            id="restore-catalog"
            defaults={{
              currentPassword: "",
              confirm: false,
              minimumSequence: catalog.minimumSequence,
              providerFloors: JSON.stringify(catalog.providerFloors, null, 2),
            }}
            confirmation="I independently verified this source and keys, and understand that post-backup revocations are unknown"
            pending={reviewCatalogMutation.isPending}
            error={reviewCatalogMutation.error?.message}
            catalog
            onSubmit={({
              currentPassword,
              minimumSequence,
              providerFloors,
            }) => {
              if (catalog.source) {
                reviewCatalogMutation.mutate({
                  kind: "catalog",
                  revision: catalogQuery.data.source.revision,
                  source: catalog.source,
                  keyIds: catalog.keyIds,
                  currentPassword,
                  minimumSequence,
                  providerFloors: JSON.parse(providerFloors),
                  acknowledgeUnknownPostBackupRevocations: true,
                });
              }
            }}
          />
          <Button
            type="submit"
            form="restore-catalog"
            disabled={reviewCatalogMutation.isPending}
          >
            {reviewCatalogMutation.isPending
              ? "Reviewing…"
              : "Review catalog trust"}
          </Button>
        </>
      )}
      {catalog.state === "refresh-required" && (
        <Button
          disabled={refreshCatalogMutation.isPending}
          onClick={() => refreshCatalogMutation.mutate()}
        >
          {refreshCatalogMutation.isPending
            ? "Refreshing…"
            : "Refresh reviewed catalog"}
        </Button>
      )}
      {refreshCatalogMutation.error && (
        <p role="alert">{refreshCatalogMutation.error.message}</p>
      )}
    </section>
  );
}
export function RecoveryReview({ report }: { report: RestoreReport | null }) {
  if (!report) {
    return null;
  }
  return (
    <Card>
      <CardContent className="space-y-5">
        <h2 className="text-xl font-semibold">Recovery review</h2>
        <p>
          Exported {report.exportTime}. Restored {report.restoredAt}.
          Installation {report.installationId}.
        </p>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Exported origin</dt>
            <dd className="break-all">{report.sourceOrigin}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Recovery origin</dt>
            <dd className="break-all">{report.destinationOrigin}</dd>
          </div>
        </dl>
        <p className="text-sm">
          {report.changedOrigin
            ? "Origin changed: update client targets and provider callback registrations before reconnecting."
            : "Same origin: client registration and authorization are still required again."}
        </p>
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Authority reset counts
          </summary>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            {Object.entries(report.resetCounts).map(([category, count]) => {
              return (
                <div key={category}>
                  <dt className="text-muted-foreground">
                    {(
                      {
                        session: "Owner browser sessions",
                        management_credential: "CLI Management Credentials",
                        owner_bootstrap: "Owner setup codes",
                        consumer_enrollment: "Group Enrollment Passwords",
                        connection_update: "Pending catalog updates",
                        upstream_oauth_attempt:
                          "Pending provider consent flows",
                        consumer_record:
                          "Consumer registrations, grants, tokens and protocol keys",
                        client_authorization: "Client Authorizations",
                      } as Record<string, string>
                    )[category] ?? "Other inactive authority"}
                  </dt>
                  <dd>{count}</dd>
                </div>
              );
            })}
          </dl>
        </details>
        <p className="text-sm">
          Old Owner sessions, CLI credentials, consumer registrations, grants
          and tokens cannot be reused. Enroll new CLI credentials and register
          and authorize every consumer again. Use the destination origin as its
          target. Review each Access Group before enrollment.
        </p>
        {report.limits.map((limit) => {
          return (
            <p key={limit} className="text-sm text-muted-foreground">
              {limit}
            </p>
          );
        })}
        {report.groups.map((group) => {
          return <GroupReview key={group.id} group={group} />;
        })}
        {report.connections.map((connection) => {
          return (
            <ConnectionReview key={connection.id} connection={connection} />
          );
        })}
        <CatalogReview catalog={report.catalog} />
      </CardContent>
    </Card>
  );
}
