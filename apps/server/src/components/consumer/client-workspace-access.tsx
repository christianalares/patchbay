import { useMutation } from "@tanstack/react-query";
import { useId } from "react";
import { mutationOptions } from "../../mutations";
import type { QueryOutput } from "../../queries";
import { QueryError } from "../dashboard/query-state";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../ui/collapsible";
import { Label } from "../ui/label";

type WorkspaceAccess = NonNullable<
  QueryOutput["consumer"]["personalAuthorizations"]["items"][number]["workspaceAccess"]
>;

export function ClientWorkspaceAccess({
  personalId,
  authorizationId,
  access,
}: {
  personalId: string;
  authorizationId: string;
  access: WorkspaceAccess;
}) {
  const id = useId();
  const setWorkspaceAccessMutation = useMutation(
    mutationOptions.consumer.setClientWorkspaceAccess(),
  );
  const { isPending, error } = setWorkspaceAccessMutation;
  const automaticId = `${id}-automatic`;
  const automaticDescriptionId = `${id}-automatic-description`;

  return (
    <Collapsible className="mt-1">
      <CollapsibleTrigger render={<Button variant="outline" size="sm" />}>
        Workspace access
      </CollapsibleTrigger>
      <CollapsibleContent className="max-w-xs space-y-3 py-3">
        <p className="text-xs text-muted-foreground">
          Changes apply immediately. Shared tools follow your current Connection
          Grants.
        </p>
        <div className="space-y-2 border-b pb-3">
          <div className="flex items-center gap-2">
            <Checkbox
              id={automaticId}
              aria-describedby={automaticDescriptionId}
              checked={access.autoIncludeSharedWorkspaces}
              disabled={isPending}
              onCheckedChange={(enabled) => {
                setWorkspaceAccessMutation.mutate({
                  kind: "automatic",
                  personalId,
                  authorizationId,
                  enabled,
                });
              }}
            />
            <Label htmlFor={automaticId}>
              Include newly joined Shared Workspaces
            </Label>
          </div>
          <p
            id={automaticDescriptionId}
            className="text-xs text-muted-foreground"
          >
            Changing this setting keeps your current selections.
          </p>
        </div>
        <ul className="space-y-3">
          {access.workspaces.map(({ id: workspaceId, name, kind, enabled }) => {
            const controlId = `${id}-${workspaceId}`;
            const kindLabel = kind === "personal" ? "Personal" : "Shared";
            return (
              <li key={workspaceId} className="flex items-center gap-2">
                <Checkbox
                  id={controlId}
                  aria-label={`${name} (${kindLabel})`}
                  checked={enabled}
                  disabled={isPending}
                  onCheckedChange={(checked) => {
                    setWorkspaceAccessMutation.mutate({
                      kind: "workspace",
                      personalId,
                      authorizationId,
                      workspaceId,
                      enabled: checked,
                    });
                  }}
                />
                <Label htmlFor={controlId} className="min-w-0">
                  <span className="min-w-0 break-words">{name}</span>
                  <span className="shrink-0 text-muted-foreground">
                    {kindLabel}
                  </span>
                </Label>
              </li>
            );
          })}
        </ul>
        <div
          role="status"
          className={isPending ? "text-xs text-muted-foreground" : "sr-only"}
        >
          {isPending && "Saving Workspace access…"}
        </div>
        {error && (
          <QueryError
            title="Workspace access could not be saved"
            message={error.message}
            onRetry={() => {
              const input = setWorkspaceAccessMutation.variables;
              if (input) {
                setWorkspaceAccessMutation.mutate(input);
              }
            }}
          />
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
