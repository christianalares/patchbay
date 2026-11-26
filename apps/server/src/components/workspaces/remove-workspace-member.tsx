import { useMutation } from "@tanstack/react-query";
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

export function RemoveWorkspaceMember({
  scope,
  member,
}: {
  scope: ConnectionWorkspace;
  member: Pick<
    QueryOutput["workspaces"]["members"]["members"][number],
    "id" | "name"
  >;
}) {
  const removal = useMutation(mutationOptions.workspaces.removeMember(scope));
  return (
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>
          Remove {member.name} from this Workspace?
        </AlertDialogTitle>
        <AlertDialogDescription>
          Their Shared Workspace access and pending invitations end immediately.
          Connections that rely on their provider credentials pause until
          repaired.
        </AlertDialogDescription>
      </AlertDialogHeader>
      {removal.error && <p role="alert">{removal.error.message}</p>}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={removal.isPending}>
          Cancel
        </AlertDialogCancel>
        <AlertDialogAction
          variant="destructive"
          disabled={removal.isPending}
          onClick={() => {
            removal.mutate(
              { memberId: member.id },
              { onSuccess: () => alerts.popModal() },
            );
          }}
        >
          {removal.isPending ? "Removing…" : "Remove member"}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}
