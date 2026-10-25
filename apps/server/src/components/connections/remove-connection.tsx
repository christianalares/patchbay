import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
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

export function RemoveConnection({
  connection,
}: {
  connection: QueryOutput["connections"]["list"][number];
}) {
  const navigate = useNavigate();
  const removeConnectionMutation = useMutation(
    mutationOptions.connections.remove(),
  );
  return (
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Remove {connection.name}?</AlertDialogTitle>
        <AlertDialogDescription>
          This erases the local Connection, its credentials, and its grants in
          every Access Group. Local deletion does not revoke access at the
          upstream provider.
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
                  void navigate({ to: "/connections" });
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
