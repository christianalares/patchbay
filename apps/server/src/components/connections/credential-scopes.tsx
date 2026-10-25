import { useMutation, useQuery } from "@tanstack/react-query";
import { mutationOptions } from "../../mutations";
import { type QueryOutput, queryOptions } from "../../queries";
import { ConsolidateConnectionForm } from "../forms/consolidate-connection-form";
import { CredentialScopeForm } from "../forms/credential-scope-form";
import { CredentialScopeTokenForm } from "../forms/credential-scope-token-form";
import { Button } from "../ui/button";

type Connection = QueryOutput["connections"]["inspect"];
export function CredentialScopes({ connection }: { connection: Connection }) {
  const add = useMutation(mutationOptions.connections.addScope());
  const remove = useMutation(mutationOptions.connections.removeScope());
  const replace = useMutation(mutationOptions.connections.replaceScope());
  const consolidate = useMutation(mutationOptions.connections.consolidate());
  const connections = useQuery(queryOptions.connections.list());
  const candidates =
    connections.data?.filter((candidate) => {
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
  const id = `scope-${connection.id}`;
  return (
    <section className="space-y-3 rounded-md border p-3">
      <h3 className="font-medium">Credential scopes</h3>
      <p className="text-sm text-muted-foreground">
        Primary · {connection.credential.type} · {connection.credential.status}
      </p>
      {connection.sourceIdentity && (
        <p className="text-sm">Declared source: {connection.sourceIdentity}</p>
      )}
      {connection.credentialScopes.map((scope) => {
        return (
          <div key={scope.id} className="space-y-2 border-t pt-3">
            <p>
              {scope.label} · {scope.credentialStatus}
            </p>
            <Button
              variant="outline"
              disabled={remove.isPending}
              onClick={() => {
                return remove.mutate({
                  id: connection.id,
                  revision: connection.revision,
                  scopeId: scope.id,
                });
              }}
            >
              Remove {scope.label}
            </Button>
            <details>
              <summary className="cursor-pointer text-sm">
                Replace {scope.label} token
              </summary>
              <CredentialScopeTokenForm
                key={scope.credentialGeneration}
                id={`${id}-${scope.id}`}
                pending={replace.isPending}
                error={replace.error?.message}
                onSubmit={(secret) => {
                  return replace.mutate({
                    id: connection.id,
                    revision: connection.revision,
                    scopeId: scope.id,
                    credential:
                      scope.credentialType === "header"
                        ? {
                            type: "header",
                            headerName: scope.headerName ?? "",
                            secret,
                          }
                        : { type: "bearer", secret },
                  });
                }}
              />
              <Button
                type="submit"
                form={`${id}-${scope.id}`}
                disabled={replace.isPending}
              >
                Save replacement token
              </Button>
            </details>
          </div>
        );
      })}
      {remove.error && <p role="alert">{remove.error.message}</p>}
      {connections.error && (
        <div role="alert">
          <p>
            Saved Connections could not be loaded: {connections.error.message}
          </p>
          <Button
            variant="outline"
            onClick={() => {
              void connections.refetch();
            }}
          >
            Retry saved Connections
          </Button>
        </div>
      )}
      {consolidate.isSuccess && (
        <p role="status">
          Credentials consolidated. Current access is preserved as Selected
          tools; future tools require selection.
        </p>
      )}
      {candidates.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Consolidate a saved Connection
          </summary>
          <ConsolidateConnectionForm
            id={`${id}-consolidate`}
            sourceIdentity={connection.sourceIdentity}
            candidates={candidates}
            pending={consolidate.isPending}
            error={consolidate.error?.message}
            onSubmit={(input) => {
              const source = candidates.find(
                (candidate) => candidate.id === input.sourceId,
              );
              if (source) {
                consolidate.mutate({
                  ...input,
                  id: connection.id,
                  revision: connection.revision,
                  sourceRevision: source.revision,
                  confirmSameSource: true,
                  confirmFreezeAccess: true,
                });
              }
            }}
          />
          <Button
            type="submit"
            form={`${id}-consolidate`}
            disabled={consolidate.isPending}
          >
            Consolidate saved credential
          </Button>
        </details>
      )}
      <details>
        <summary className="cursor-pointer text-sm font-medium">
          Add credential scope
        </summary>
        <CredentialScopeForm
          key={connection.revision}
          id={id}
          sourceIdentity={connection.sourceIdentity}
          pending={add.isPending}
          error={add.error?.message}
          onSubmit={(input) => {
            return add.mutate({
              id: connection.id,
              revision: connection.revision,
              label: input.label,
              sourceIdentity: input.sourceIdentity,
              confirmSameSource: true,
              credential: { type: "bearer", secret: input.secret },
            });
          }}
        />
        <Button type="submit" form={id} disabled={add.isPending}>
          {add.isPending ? "Saving…" : "Add scope"}
        </Button>
        {add.isSuccess && (
          <p role="status">
            Credential scope saved. Refresh tools to verify it.
          </p>
        )}
      </details>
    </section>
  );
}
