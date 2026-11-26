import { useMutation } from "@tanstack/react-query";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { WorkspaceNameForm } from "../../../../components/forms/workspace-name-form";
import { Badge } from "../../../../components/ui/badge";
import { Button } from "../../../../components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "../../../../components/ui/card";
import { RequestResultError } from "../../../../lib/request-result";
import { mutationOptions } from "../../../../mutations";
import type { QueryOutput } from "../../../../queries";

export const Route = createFileRoute("/_protected/workspaces/$workspaceId/")({
  component: Workspace,
});

const roles = {
  owner: "Workspace Owner",
  admin: "Workspace Admin",
  member: "Workspace Member",
} as const;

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
  return (
    <>
      <Badge className="mt-3" variant="secondary">
        {roles[workspace.role]}
      </Badge>
      {workspace.role !== "member" && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Workspace settings</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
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
          </CardContent>
        </Card>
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
        </dl>
        {workspace.installationOperator && (
          <Badge variant="secondary">Installation Operator</Badge>
        )}
      </CardContent>
    </Card>
  );
}
