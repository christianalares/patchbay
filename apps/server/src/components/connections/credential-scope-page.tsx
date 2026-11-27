import { teamCredentialControlInput } from "@patchbay/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { connectionAccessDenied } from "../../lib/connection-workspace";
import { mutationOptions } from "../../mutations";
import { type QueryOutput, queryOptions } from "../../queries";
import { ConsolidateConnectionForm } from "../forms/consolidate-connection-form";
import { CredentialScopeForm } from "../forms/credential-scope-form";
import { CredentialScopeTokenForm } from "../forms/credential-scope-token-form";
import {
  PageContent,
  PageDescription,
  PageFooter,
  PageHeader,
  PageTitle,
} from "../page";
import { Button, buttonVariants } from "../ui/button";
import {
  useConnectionRoutes,
  useConnectionWorkspace,
} from "./connection-workspace";

type Connection = QueryOutput["connections"]["inspect"];
type Mode = "add" | "replace" | "consolidate";

export function CredentialScopePage({
  id,
  mode,
  scopeId,
}: {
  id: string;
  mode: Mode;
  scopeId?: string;
}) {
  const workspace = useConnectionWorkspace();
  const query = useQuery(queryOptions.connections.inspect(id, workspace));
  if (!query.data || connectionAccessDenied(query.error)) {
    return query.error ? (
      <p role="alert">{query.error.message}</p>
    ) : (
      <p role="status">Loading credential…</p>
    );
  }
  return (
    <>
      {query.error && (
        <p role="alert">
          Refresh failed. Your draft is retained. {query.error.message}
        </p>
      )}
      <CredentialEditor connection={query.data} mode={mode} scopeId={scopeId} />
    </>
  );
}

function CredentialEditor({
  connection: current,
  mode,
  scopeId,
}: {
  connection: Connection;
  mode: Mode;
  scopeId?: string | undefined;
}) {
  const [connection] = useState(current);
  const navigate = useNavigate();
  const routes = useConnectionRoutes();
  const workspace = useConnectionWorkspace();
  const candidatesQuery = useQuery({
    ...queryOptions.connections.list(),
    enabled: mode === "consolidate",
  });
  const revisions = useRef(new Map<string, number>());
  const add = useMutation(mutationOptions.connections.addScope());
  const replace = useMutation(
    mutationOptions.connections.replaceScope(workspace),
  );
  const consolidate = useMutation(mutationOptions.connections.consolidate());
  const scope = connection.credentialScopes.find((item) => item.id === scopeId);
  const candidates =
    candidatesQuery.data?.filter((candidate) => {
      return (
        candidate.id !== connection.id &&
        !candidate.catalog &&
        candidate.endpoint === connection.endpoint &&
        candidate.network === connection.network &&
        candidate.protocolVersion === connection.protocolVersion &&
        ["bearer", "header"].includes(candidate.credential.type) &&
        candidate.credentialScopes.length === 0
      );
    }) ?? [];
  for (const candidate of candidates) {
    if (!revisions.current.has(candidate.id)) {
      revisions.current.set(candidate.id, candidate.revision);
    }
  }
  const done = () => {
    void navigate(routes.authentication(connection.id));
  };
  const pending = add.isPending || replace.isPending || consolidate.isPending;
  const formId = `credential-${connection.id}-${mode}`;
  const title =
    mode === "add"
      ? "Add credential"
      : mode === "consolidate"
        ? "Use a saved credential"
        : `Replace ${scope?.label ?? "credential"} token`;
  if (mode === "replace" && !scope) {
    return (
      <p role="alert">
        This credential no longer exists. Return to Authentication to review the
        current setup.
      </p>
    );
  }
  return (
    <PageContent className="max-w-2xl">
      <Link
        {...routes.authentication(connection.id)}
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Credentials
      </Link>
      <PageHeader>
        <PageTitle>{title}</PageTitle>
        <PageDescription>
          {mode === "replace"
            ? "Replace only this credential. The other credentials stay saved. Refresh tools after saving to check its access."
            : "Add a token for another set of tools in this connection. All credentials must belong to the same source account or service installation."}
        </PageDescription>
      </PageHeader>
      {current.revision !== connection.revision && (
        <p role="status">
          This Connection changed. Your draft is retained against the earlier
          revision. Reopen this page to review the latest setup before retrying.
        </p>
      )}
      <div className="rounded-xl border bg-card p-5 sm:p-6">
        {mode === "add" && (
          <CredentialScopeForm
            id={formId}
            sourceIdentity={connection.sourceIdentity}
            pending={pending}
            error={add.error?.message}
            onSubmit={(input) => {
              add.mutate(
                {
                  id: connection.id,
                  revision: connection.revision,
                  label: input.label,
                  sourceIdentity: input.sourceIdentity,
                  confirmSameSource: true,
                  credential: { type: "bearer", secret: input.secret },
                },
                { onSuccess: done },
              );
            }}
          />
        )}
        {mode === "replace" && scope && (
          <CredentialScopeTokenForm
            id={formId}
            allowTeamCredential={!!workspace}
            pending={pending}
            error={replace.error?.message}
            onSubmit={(secret, teamResource) => {
              const team = teamCredentialControlInput(teamResource);
              replace.mutate(
                {
                  id: connection.id,
                  revision: connection.revision,
                  scopeId: scope.id,
                  credential:
                    scope.credentialType === "header"
                      ? {
                          type: "header",
                          headerName: scope.headerName ?? "",
                          secret,
                          ...team,
                        }
                      : { type: "bearer", secret, ...team },
                },
                { onSuccess: done },
              );
            }}
          />
        )}
        {mode === "consolidate" && (
          <>
            {candidatesQuery.error && (
              <div className="space-y-3">
                <p role="alert">
                  Could not refresh saved Connections. Your draft is retained.{" "}
                  {candidatesQuery.error.message}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  disabled={candidatesQuery.isFetching}
                  onClick={() => void candidatesQuery.refetch()}
                >
                  Retry saved Connections
                </Button>
              </div>
            )}
            {candidatesQuery.isPending ? (
              <p role="status">Loading saved Connections…</p>
            ) : candidatesQuery.error &&
              !candidatesQuery.data ? null : candidates.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No compatible saved Connections. Choose a connection with the
                same endpoint and a single token, or add a new credential
                instead.
              </p>
            ) : (
              <ConsolidateConnectionForm
                id={formId}
                sourceIdentity={connection.sourceIdentity}
                candidates={candidates}
                pending={pending}
                error={consolidate.error?.message}
                onSubmit={(input) => {
                  const source = candidates.find(
                    (candidate) => candidate.id === input.sourceId,
                  );
                  if (source) {
                    consolidate.mutate(
                      {
                        ...input,
                        confirmSameSource: true,
                        confirmFreezeAccess: true,
                        id: connection.id,
                        revision: connection.revision,
                        sourceRevision:
                          revisions.current.get(source.id) ?? source.revision,
                      },
                      { onSuccess: done },
                    );
                  }
                }}
              />
            )}
          </>
        )}
      </div>
      <PageFooter>
        <Link
          className={buttonVariants({ variant: "outline" })}
          {...routes.authentication(connection.id)}
        >
          Cancel
        </Link>
        {(mode !== "consolidate" || candidates.length > 0) && (
          <Button type="submit" form={formId} disabled={pending}>
            {pending
              ? "Saving…"
              : mode === "add"
                ? "Add credential"
                : mode === "replace"
                  ? "Save replacement token"
                  : "Consolidate saved credential"}
          </Button>
        )}
      </PageFooter>
    </PageContent>
  );
}
