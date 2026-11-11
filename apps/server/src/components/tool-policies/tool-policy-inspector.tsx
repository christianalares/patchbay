import { useMutation, useQuery } from "@tanstack/react-query";
import { ClientOnly } from "@tanstack/react-router";
import { useState } from "react";
import { mutationOptions } from "../../mutations";
import { queryOptions } from "../../queries";
import { ToolPolicyForm } from "../forms/tool-policy-form";
import { PageContent, PageDescription, PageHeader, PageTitle } from "../page";
import { Button } from "../ui/button";

export function ToolPolicyInspector({
  id,
  connectionId,
}: {
  id: string;
  connectionId: string;
}) {
  const [draftVersion, setDraftVersion] = useState(0);
  const inventoryQuery = useQuery(
    queryOptions.toolPolicies.inventory(id, connectionId),
  );
  const saveMutation = useMutation(mutationOptions.toolPolicies.save());
  const probeMutation = useMutation(mutationOptions.connections.probe());
  const inventory = inventoryQuery.data;
  const pending = saveMutation.isPending || probeMutation.isPending;
  return (
    <PageContent>
      <PageHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PageTitle>Tool permissions</PageTitle>
          <Button
            variant="outline"
            disabled={pending || inventoryQuery.isFetching}
            onClick={() => {
              probeMutation.mutate(
                { id: connectionId },
                {
                  onSuccess: () => {
                    saveMutation.reset();
                    setDraftVersion((value) => value + 1);
                  },
                },
              );
            }}
          >
            {probeMutation.isPending
              ? "Refreshing…"
              : "Refresh definitions and policy"}
          </Button>
        </div>
        <PageDescription>
          {inventory
            ? `${inventory.groupName} · ${inventory.connection.name} · ${inventory.connection.providerName}`
            : "Review tools and access for this group."}
        </PageDescription>
      </PageHeader>
      <p className="text-xs text-muted-foreground">
        Refreshing definitions discards pending policy edits and loads current
        rules.
      </p>
      {inventoryQuery.isPending && (
        <p role="status">Loading tool permissions…</p>
      )}
      {inventoryQuery.error && (
        <p role="alert">{inventoryQuery.error.message}</p>
      )}
      {probeMutation.error && <p role="alert">{probeMutation.error.message}</p>}
      {inventory && (
        <>
          <ClientOnly fallback={<p>Loading policy controls…</p>}>
            <ToolPolicyForm
              key={draftVersion}
              inventory={inventory}
              pending={pending}
              error={saveMutation.error?.message}
              onSubmit={(input) => {
                saveMutation.mutate(input, {
                  onSuccess: () => setDraftVersion((value) => value + 1),
                });
              }}
            />
          </ClientOnly>
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">
              Connection target and identity
            </summary>
            <p className="mt-2 break-all">{inventory.connection.endpoint}</p>
            <p className="mt-2 break-all">{connectionId}</p>
          </details>
        </>
      )}
    </PageContent>
  );
}
