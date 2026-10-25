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

export function RemoveAccessGroup({
  group,
}: {
  group: QueryOutput["accessGroups"]["list"][number];
}) {
  const navigate = useNavigate();
  const removeGroupMutation = useMutation(
    mutationOptions.accessGroups.remove(),
  );
  return (
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Delete {group.name}?</AlertDialogTitle>
        <AlertDialogDescription>
          This permanently removes the Access Group and its grants. Shared
          Connections remain available to other groups. Reusing this name
          creates a new ID.
        </AlertDialogDescription>
      </AlertDialogHeader>
      {removeGroupMutation.error && (
        <p role="alert">{removeGroupMutation.error.message}</p>
      )}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={removeGroupMutation.isPending}>
          Cancel
        </AlertDialogCancel>
        <AlertDialogAction
          variant="destructive"
          disabled={removeGroupMutation.isPending}
          onClick={() => {
            removeGroupMutation.mutate(
              { id: group.id, revision: group.revision },
              {
                onSuccess: () => {
                  alerts.popModal();
                  void navigate({ to: "/access-groups" });
                },
              },
            );
          }}
        >
          {removeGroupMutation.isPending ? "Deleting…" : "Confirm deletion"}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}
