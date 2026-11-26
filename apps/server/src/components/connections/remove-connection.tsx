import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { ConnectionWorkspace } from "../../lib/connection-workspace";
import { mutationOptions } from "../../mutations";
import { alerts } from "../../overlays";
import type { QueryOutput } from "../../queries";
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog";

import { useConnectionRoutes } from "./connection-workspace";

export function RemoveConnection({
  connection,
  scope,
}: {
  scope?: ConnectionWorkspace;
  connection: QueryOutput["connections"]["list"][number];
}) {
  const navigate = useNavigate();
  const routes = useConnectionRoutes(scope?.workspaceId);
  const removeConnectionMutation = useMutation(
    mutationOptions.connections.remove(scope),
  );
  return (
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Remove {connection.name}?</AlertDialogTitle>
        <AlertDialogDescription>
          {scope
            ? "This erases the Connection and its saved credentials from this Workspace."
            : "This erases the local Connection, its credentials, and its grants in every Access Group."}{" "}
          Local deletion does not revoke access at the upstream provider.
        </AlertDialogDescription>
      </AlertDialogHeader>
      {removeConnectionMutation.error && (
        <p role="alert">{removeConnectionMutation.error.message}</p>
      )}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={removeConnectionMutation.isPending}>
          Cancel
        </AlertDialogCancel>
        <AlertDialogAction
          variant="destructive"
          disabled={removeConnectionMutation.isPending}
          onClick={() => {
            return removeConnectionMutation.mutate(
              {
                id: connection.id,
                revision: connection.revision,
              },
              {
                onSuccess: () => {
                  alerts.popModal();
                  void navigate(routes.list());
                },
              },
            );
          }}
        >
          {removeConnectionMutation.isPending ? "Removing…" : "Confirm removal"}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}
