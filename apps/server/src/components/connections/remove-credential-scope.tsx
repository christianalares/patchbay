import { useMutation } from "@tanstack/react-query";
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

type Connection = QueryOutput["connections"]["inspect"];
export function RemoveCredentialScope({
  connection,
  scopeId,
  label,
  toolCount,
}: {
  connection: Connection;
  scopeId: string;
  label: string;
  toolCount: number;
}) {
  const remove = useMutation(mutationOptions.connections.removeScope());
  return (
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Remove {label}?</AlertDialogTitle>
        <AlertDialogDescription>
          This removes the saved token from Patchbay. {toolCount} currently
          routed tool{toolCount === 1 ? " uses" : "s use"} this credential.
          Refresh tools afterward to review the remaining access. It does not
          revoke the token at the provider.
        </AlertDialogDescription>
      </AlertDialogHeader>
      {remove.error && <p role="alert">{remove.error.message}</p>}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={remove.isPending}>
          Cancel
        </AlertDialogCancel>
        <AlertDialogAction
          variant="destructive"
          disabled={remove.isPending}
          onClick={() => {
            remove.mutate(
              { id: connection.id, revision: connection.revision, scopeId },
              { onSuccess: () => alerts.popModal() },
            );
          }}
        >
          {remove.isPending ? "Removing…" : "Remove credential"}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}
