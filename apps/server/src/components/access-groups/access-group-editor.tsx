import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { mutationOptions } from "../../mutations";
import type { QueryOutput } from "../../queries";
import { AccessGroupForm } from "../forms/access-group-form";
import {
  PageContent,
  PageDescription,
  PageFooter,
  PageHeader,
  PageTitle,
} from "../page";
import { Button } from "../ui/button";

export function AccessGroupEditor({
  group,
}: {
  group: QueryOutput["accessGroups"]["list"][number] | undefined;
}) {
  const navigate = useNavigate();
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
    <PageContent>
      <PageHeader>
        <PageTitle>
          {group ? "Rename Access Group" : "Create Access Group"}
        </PageTitle>
        <PageDescription>
          {group
            ? "Change its display name. Its ID and saved grants stay the same."
            : "Give the group a name, then choose which connections it can use."}
        </PageDescription>
      </PageHeader>
      <AccessGroupForm
        id="access-group-editor"
        defaults={{ name: group?.name ?? "" }}
        pending={pending}
        error={error?.message}
        onSubmit={(input) => {
          const onSuccess = (
            saved: QueryOutput["accessGroups"]["list"][number],
          ) => {
            return navigate({
              to: "/access-groups/$groupId",
              params: { groupId: saved.id },
            });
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
      <PageFooter>
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => {
            return group
              ? navigate({
                  to: "/access-groups/$groupId",
                  params: { groupId: group.id },
                })
              : navigate({ to: "/access-groups" });
          }}
        >
          Cancel
        </Button>
        <Button type="submit" form="access-group-editor" disabled={pending}>
          {pending ? "Saving…" : "Save Access Group"}
        </Button>
      </PageFooter>
    </PageContent>
  );
}
