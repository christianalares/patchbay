import {
  assignableInvitationRoles,
  personalShortcutPrefix,
  workspaceRoleLabels,
} from "@patchbay/contracts";
import { useMutation } from "@tanstack/react-query";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { WorkspaceNameForm } from "../../../../components/forms/workspace-name-form";
import { WorkspaceShortcutPrefixForm } from "../../../../components/forms/workspace-shortcut-prefix-form";
import { Badge } from "../../../../components/ui/badge";
import { Button } from "../../../../components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "../../../../components/ui/card";
import { WorkspaceMembers } from "../../../../components/workspaces/workspace-members";
import { RequestResultError } from "../../../../lib/request-result";
import { mutationOptions } from "../../../../mutations";
import type { QueryOutput } from "../../../../queries";

export const Route = createFileRoute("/_protected/workspaces/$workspaceId/")({
  component: Workspace,
});

function Workspace() {
  const { personalId, personalWorkspace, selectedWorkspace } =
    Route.useRouteContext();
  return (
    <main>
      <p id="workspace-kind" className="mb-1 text-sm text-muted-foreground">
        {selectedWorkspace.kind === "personal" ? "Personal" : "Shared"}
      </p>
      <h1
        aria-describedby="workspace-kind"
        className="text-3xl font-semibold tracking-tight"
      >
        {selectedWorkspace.name}
      </h1>
      <nav
        aria-label="Workspace resources"
        className="mt-4 flex gap-4 text-sm font-medium underline"
      >
        <Link
          to="/workspaces/$workspaceId/connections"
          params={{ workspaceId: selectedWorkspace.id }}
        >
          Connections
        </Link>
        {(selectedWorkspace.kind === "personal" ||
          selectedWorkspace.role !== "member") && (
          <Link
            to="/workspaces/$workspaceId/bots"
            params={{ workspaceId: selectedWorkspace.id }}
          >
            Bots
          </Link>
        )}
      </nav>
      {selectedWorkspace.kind === "shared" && (
        <SharedWorkspace
          key={selectedWorkspace.id}
          personalId={personalId}
          workspace={selectedWorkspace}
        />
      )}
      {selectedWorkspace.kind === "personal" && personalWorkspace && (
        <PersonalWorkspace workspace={personalWorkspace} />
      )}
    </main>
  );
}

function SharedWorkspace({
  personalId,
  workspace,
}: {
  personalId: string;
  workspace: Extract<QueryOutput["workspaces"]["inspect"], { kind: "shared" }>;
}) {
  const router = useRouter();
  const renameWorkspaceMutation = useMutation(
    mutationOptions.workspaces.rename(personalId),
  );
  const editShortcutPrefixMutation = useMutation(
    mutationOptions.workspaces.editShortcutPrefix(personalId),
  );
  return (
    <>
      <Badge className="mt-3" variant="secondary">
        {workspaceRoleLabels[workspace.role]}
      </Badge>
      {workspace.role !== "member" && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Workspace settings</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {assignableInvitationRoles(workspace.role).length > 0 && (
              <Link
                to="/workspaces/$workspaceId/invite"
                params={{ workspaceId: workspace.id }}
                className="inline-block text-sm font-medium underline underline-offset-4"
              >
                Invite member
              </Link>
            )}
            <WorkspaceNameForm
              key={workspace.name}
              id="rename-workspace"
              name={workspace.name}
              pending={renameWorkspaceMutation.isPending}
              error={renameWorkspaceMutation.error?.message}
              onSubmit={(input) => {
                renameWorkspaceMutation.mutate(
                  { ...input, id: workspace.id },
                  {
                    onSuccess: () => router.invalidate(),
                    onError: (error) => {
                      if (
                        error instanceof RequestResultError &&
                        error.code === "WORKSPACE_UNAVAILABLE"
                      ) {
                        void router.invalidate();
                      }
                    },
                  },
                );
              }}
            />
            <Button
              type="submit"
              form="rename-workspace"
              disabled={renameWorkspaceMutation.isPending}
            >
              {renameWorkspaceMutation.isPending
                ? "Saving…"
                : "Save Workspace name"}
            </Button>
            <WorkspaceShortcutPrefixForm
              id="edit-shortcut-prefix"
              prefix={workspace.shortcutPrefix ?? ""}
              pending={editShortcutPrefixMutation.isPending}
              error={editShortcutPrefixMutation.error?.message}
              onSubmit={(input, onSaved) => {
                editShortcutPrefixMutation.mutate(
                  { ...input, id: workspace.id },
                  {
                    onSuccess: (saved) => {
                      onSaved(saved.shortcutPrefix);
                      return router.invalidate();
                    },
                    onError: (error) => {
                      if (
                        error instanceof RequestResultError &&
                        error.code === "WORKSPACE_UNAVAILABLE"
                      ) {
                        void router.invalidate();
                      }
                    },
                  },
                );
              }}
            />
            <Button
              type="submit"
              form="edit-shortcut-prefix"
              disabled={editShortcutPrefixMutation.isPending}
            >
              {editShortcutPrefixMutation.isPending
                ? "Saving…"
                : "Save Shortcut Prefix"}
            </Button>
          </CardContent>
        </Card>
      )}
      {workspace.role !== "member" && (
        <WorkspaceMembers scope={{ personalId, workspaceId: workspace.id }} />
      )}
    </>
  );
}

function PersonalWorkspace({
  workspace,
}: {
  workspace: NonNullable<QueryOutput["identity"]["workspace"]>;
}) {
  return (
    <Card className="mt-6">
      <CardContent className="space-y-5">
        <dl className="space-y-2">
          <div>
            <dt className="text-sm text-muted-foreground">GitHub account</dt>
            <dd>@{workspace.githubLogin}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">Email</dt>
            <dd>{workspace.email}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">Shortcut Prefix</dt>
            <dd>{personalShortcutPrefix}</dd>
          </div>
        </dl>
        {workspace.installationOperator && (
          <Badge variant="secondary">Installation Operator</Badge>
        )}
      </CardContent>
    </Card>
  );
}
