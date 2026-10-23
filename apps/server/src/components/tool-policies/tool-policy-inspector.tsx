import { useMutation, useQuery } from "@tanstack/react-query";
import { ClientOnly } from "@tanstack/react-router";
import { mutationOptions } from "../../mutations";
import { type QueryOutput, queryOptions } from "../../queries";
import { AccessModeForm } from "../forms/access-mode-form";
import { ToolClassificationForm } from "../forms/tool-classification-form";
import { ToolRulesForm } from "../forms/tool-rules-form";
import { Button } from "../ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";

export function ToolPolicyInspector({
  id,
  connectionId,
}: {
  id: string;
  connectionId: string;
}) {
  const inventoryQuery = useQuery(
    queryOptions.toolPolicies.inventory(id, connectionId),
  );
  const grantMutation = useMutation(mutationOptions.accessGroups.grant());
  const probeMutation = useMutation(mutationOptions.connections.probe());
  const inventory = inventoryQuery.data;
  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Tool policy</DialogTitle>
        <DialogDescription>
          Review current definitions and effective permissions. Changes apply
          live to existing clients.
        </DialogDescription>
      </DialogHeader>
      <Button
        variant="outline"
        disabled={
          probeMutation.isPending ||
          inventoryQuery.isFetching ||
          grantMutation.isPending
        }
        onClick={() => {
          probeMutation.mutate(
            { id: connectionId },
            {
              onSuccess: () => {
                void inventoryQuery.refetch();
              },
            },
          );
        }}
      >
        {probeMutation.isPending
          ? "Refreshing…"
          : "Refresh definitions and policy"}
      </Button>
      {inventoryQuery.isPending && <p role="status">Loading tool policy…</p>}
      {inventoryQuery.error && (
        <p role="alert">{inventoryQuery.error.message}</p>
      )}
      {probeMutation.error && <p role="alert">{probeMutation.error.message}</p>}
      {inventory && (
        <p className="break-words text-sm">
          {inventory.groupName} · {inventory.connection.name} ·{" "}
          {inventory.connection.providerName}
        </p>
      )}
      {inventory && (
        <details className="text-sm">
          <summary>Connection target and identity</summary>
          <p className="mt-2 break-all">{inventory.connection.endpoint}</p>
          <p className="mt-2 break-all text-xs text-muted-foreground">
            {inventory.connectionId}
          </p>
        </details>
      )}
      {inventory && (
        <ClientOnly fallback={<p>Loading policy forms…</p>}>
          <AccessModeForm
            key={inventory.revision}
            id="tool-access-mode"
            mode={inventory.mode}
            pending={grantMutation.isPending}
            error={grantMutation.error?.message}
            onSubmit={(input) => {
              grantMutation.mutate({
                ...input,
                id,
                connectionId,
                revision: inventory.revision,
              });
            }}
          />
          {inventory.tools.length === 0 && (
            <p>
              No observed tools. Refresh definitions to discover this
              Connection.
            </p>
          )}
          {inventory.tools.map((tool) => {
            return (
              <ToolPolicyRow
                key={`${tool.id}:${tool.observationRevision}:${inventory.revision}:${tool.classification.value}:${tool.classification.provenance}`}
                inventory={inventory}
                tool={tool}
              />
            );
          })}
        </ClientOnly>
      )}
    </DialogContent>
  );
}

function ToolPolicyRow({
  inventory,
  tool,
}: {
  inventory: QueryOutput["toolPolicies"]["inventory"];
  tool: QueryOutput["toolPolicies"]["inventory"]["tools"][number];
}) {
  const writeMutation = useMutation(mutationOptions.toolPolicies.write());
  const classifyMutation = useMutation(mutationOptions.toolPolicies.classify());
  const pending = writeMutation.isPending || classifyMutation.isPending;
  const definition = {
    connectionId: inventory.connectionId,
    toolId: tool.id,
    definitionFingerprint: tool.fingerprint,
    observationRevision: tool.observationRevision,
  };
  return (
    <section
      aria-label={tool.name}
      className="min-w-0 space-y-4 rounded-lg border p-4"
    >
      <h3 className="break-words font-medium">{tool.name}</h3>
      <p className="text-sm">
        {tool.effective.allowed ? "Allowed" : "Denied"} ·{" "}
        {tool.effective.reason}
      </p>
      <p className="text-sm">
        {tool.classification.value} · {tool.classification.provenance}
      </p>
      {tool.selection && (
        <p className="text-sm">Saved selection: {tool.selection.state}</p>
      )}
      {tool.classification.saved && (
        <p className="text-sm">
          Saved classification: {tool.classification.saved.value} ·{" "}
          {tool.classification.saved.state}
        </p>
      )}
      {!tool.available && (
        <p className="text-sm">
          {tool.reason ?? "Definition unavailable. Refresh definitions."}
        </p>
      )}
      <details className="min-w-0 text-sm">
        <summary>Definition and upstream hints (untrusted)</summary>
        <p className="mt-2 break-all text-xs">
          {tool.fingerprint ?? "No current fingerprint"}
        </p>
        <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-3 text-xs">
          {tool.definitionJson
            ? JSON.stringify(JSON.parse(tool.definitionJson), null, 2)
            : "Unavailable"}
        </pre>
      </details>
      <ToolRulesForm
        id={`rules-${tool.id}`}
        selected={tool.selection?.state === "current"}
        blocked={tool.blocked}
        available={tool.available}
        pending={pending}
        error={writeMutation.error?.message}
        onSubmit={(input) => {
          writeMutation.mutate({
            ...input,
            ...definition,
            id: inventory.id,
            revision: inventory.revision,
          });
        }}
      />
      {tool.available && tool.fingerprint && (
        <ToolClassificationForm
          id={`classification-${tool.id}`}
          classification={tool.classification.value}
          pending={pending}
          error={classifyMutation.error?.message}
          onSubmit={(input) => {
            classifyMutation.mutate({
              ...input,
              ...definition,
              definitionFingerprint: tool.fingerprint ?? "",
            });
          }}
        />
      )}
    </section>
  );
}
