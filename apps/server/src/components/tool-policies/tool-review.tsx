import { useMutation, useQuery } from "@tanstack/react-query";
import { ClientOnly, Link } from "@tanstack/react-router";
import { useState } from "react";
import { connectionAccessDenied } from "../../lib/connection-workspace";
import { mutationOptions } from "../../mutations";
import { queryOptions } from "../../queries";
import { useConnectionWorkspace } from "../connections/connection-workspace";
import { StatusBadge } from "../dashboard/status-badge";
import { ToolClassificationForm } from "../forms/tool-classification-form";
import { PageContent, PageDescription, PageHeader, PageTitle } from "../page";
import { Button } from "../ui/button";
import { effectLabels } from "./tool-policy-view";

export function ToolReview({
  connectionId,
  toolId,
  groupId,
}: {
  connectionId: string;
  toolId: string;
  groupId?: string | undefined;
}) {
  const [version, setVersion] = useState(0);
  const scope = useConnectionWorkspace();
  const connectionQuery = useQuery(
    queryOptions.connections.inspect(connectionId, scope),
  );
  const classifyMutation = useMutation(
    mutationOptions.toolPolicies.classify(scope),
  );
  const probeMutation = useMutation(mutationOptions.connections.probe(scope));
  const accessDenied = [
    connectionQuery.error,
    classifyMutation.error,
    probeMutation.error,
  ].some(connectionAccessDenied);
  const tool = accessDenied
    ? undefined
    : connectionQuery.data?.tools.find((tool) => tool.id === toolId);
  const pending = classifyMutation.isPending || probeMutation.isPending;
  return (
    <PageContent>
      {scope ? (
        <Link
          className="text-sm text-muted-foreground hover:underline"
          to="/workspaces/$workspaceId/connections/$connectionId/tools"
          params={{ workspaceId: scope.workspaceId, connectionId }}
        >
          ← Back to tools
        </Link>
      ) : groupId ? (
        <Link
          className="text-sm text-muted-foreground hover:underline"
          to="/access-groups/$groupId/connections/$connectionId"
          params={{ groupId, connectionId }}
        >
          ← Back to group permissions
        </Link>
      ) : (
        <Link
          className="text-sm text-muted-foreground hover:underline"
          to="/connections/$connectionId/tools"
          params={{ connectionId }}
        >
          ← Back to tools
        </Link>
      )}
      <PageHeader>
        <PageTitle>Review tool</PageTitle>
        <PageDescription>
          Review what this tool can do. This classification applies to this
          Connection{" "}
          {scope ? "across its Member grants." : "across all Access Groups."}
        </PageDescription>
      </PageHeader>
      <Button
        variant="outline"
        disabled={pending || connectionQuery.isFetching || accessDenied}
        onClick={() => {
          probeMutation.mutate(
            { id: connectionId },
            {
              onSuccess: () => {
                classifyMutation.reset();
                setVersion((value) => value + 1);
              },
            },
          );
        }}
      >
        {probeMutation.isPending ? "Refreshing…" : "Refresh definition"}
      </Button>
      <p className="text-xs text-muted-foreground">
        Refreshing discards the pending review and loads the current definition.
      </p>
      {connectionQuery.isPending && <p role="status">Loading tool…</p>}
      {connectionQuery.error && (
        <p role="alert">{connectionQuery.error.message}</p>
      )}
      {probeMutation.error && <p role="alert">{probeMutation.error.message}</p>}
      {connectionQuery.data && !tool && !accessDenied && (
        <p role="status">
          This tool is no longer observed. Return to Tools or refresh its
          definition.
        </p>
      )}
      {tool && (
        <section
          aria-label={tool.name}
          className="space-y-5 rounded-xl border bg-card p-5"
        >
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="break-all font-mono text-sm font-medium">
              {tool.name}
            </h2>
            <StatusBadge
              tone={
                tool.classification.value === "unknown" ? "warning" : "info"
              }
            >
              {effectLabels[tool.classification.value]}
            </StatusBadge>
          </div>
          {!tool.available && (
            <p className="text-sm text-destructive">
              {tool.reason ?? "Definition unavailable."}
            </p>
          )}
          {tool.classification.saved?.state === "invalidated" && (
            <p className="text-sm text-warning">
              The definition changed. Its previous{" "}
              {effectLabels[tool.classification.saved.value]} classification is
              no longer active.
            </p>
          )}
          <details className="text-sm" open>
            <summary className="cursor-pointer font-medium">
              Definition and provider hints
            </summary>
            <p className="mt-2 text-xs text-muted-foreground">
              Provider hints are suggestions. Review the operation and its
              arguments before establishing its effects.
            </p>
            <pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted p-3 text-xs">
              {tool.definitionJson
                ? JSON.stringify(JSON.parse(tool.definitionJson), null, 2)
                : "Definition unavailable"}
            </pre>
          </details>
          <ClientOnly fallback={<p>Loading review controls…</p>}>
            <ToolClassificationForm
              key={version}
              workspace={!!scope}
              id={`classification-${tool.id}`}
              defaults={{
                connectionId,
                toolId: tool.id,
                definitionFingerprint: tool.fingerprint ?? "",
                observationRevision: tool.observationRevision,
                classificationRevision: tool.classificationRevision,
                classification: tool.classification.value,
              }}
              available={tool.available && !!tool.fingerprint}
              pending={pending}
              error={classifyMutation.error?.message}
              onSubmit={(input) => {
                classifyMutation.mutate(input, {
                  onSuccess: () => setVersion((value) => value + 1),
                });
              }}
            />
          </ClientOnly>
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">Technical details</summary>
            <p className="mt-2 break-all">
              {tool.fingerprint ?? "No current fingerprint"}
            </p>
            <p className="mt-2">Tool ID: {tool.id}</p>
          </details>
        </section>
      )}
    </PageContent>
  );
}
