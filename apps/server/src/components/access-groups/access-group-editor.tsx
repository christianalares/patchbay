import { useMutation } from "@tanstack/react-query";
import { mutationOptions } from "../../mutations";
import { modals } from "../../overlays";
import type { QueryOutput } from "../../queries";
import { AccessGroupForm } from "../forms/access-group-form";
import { Button } from "../ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";

export function AccessGroupEditor({
  group,
}: {
  group: QueryOutput["accessGroups"]["list"][number] | undefined;
}) {
  const createGroupMutation = useMutation(
    mutationOptions.accessGroups.create(),
  );
  const renameGroupMutation = useMutation(
    mutationOptions.accessGroups.rename(),
  );
  const pending =
    createGroupMutation.isPending || renameGroupMutation.isPending;
  const error = createGroupMutation.error ?? renameGroupMutation.error;
  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>
          {group ? "Rename Access Group" : "Create Access Group"}
        </DialogTitle>
        <DialogDescription>
          {group
            ? "Change its display name. Its ID and saved grants stay the same."
            : "Give the group a name, then choose which connections it can use."}
        </DialogDescription>
      </DialogHeader>
      <AccessGroupForm
        id="access-group-editor"
        defaults={{ name: group?.name ?? "" }}
        pending={pending}
        error={error?.message}
        onSubmit={(input) => {
          const onSuccess = () => {
            return modals.popModal();
          };
          if (group) {
            renameGroupMutation.mutate(
              { ...input, id: group.id, revision: group.revision },
              { onSuccess },
            );
          } else {
            createGroupMutation.mutate(input, { onSuccess });
          }
        }}
      />
      {error && group && (
        <p className="text-sm text-muted-foreground">
          Cancel and reopen this Access Group to load its current policy before
          retrying.
        </p>
      )}
      <DialogFooter>
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => {
            return modals.popModal();
          }}
        >
          Cancel
        </Button>
        <Button type="submit" form="access-group-editor" disabled={pending}>
          {pending ? "Saving…" : "Save Access Group"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
