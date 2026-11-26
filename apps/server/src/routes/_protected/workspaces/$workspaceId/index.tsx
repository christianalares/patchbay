import { useMutation } from "@tanstack/react-query";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { Badge } from "../../../../components/ui/badge";
import { Button } from "../../../../components/ui/button";
import { Card, CardContent } from "../../../../components/ui/card";
import { FieldError } from "../../../../components/ui/field";
import { mutationOptions } from "../../../../mutations";

export const Route = createFileRoute("/_protected/workspaces/$workspaceId/")({
  beforeLoad: ({ context, params }) => {
    const workspace = context.workspace;
    if (!workspace || params.workspaceId !== workspace.id) {
      throw notFound();
    }
    return { workspace };
  },
  component: PersonalWorkspace,
});

function PersonalWorkspace() {
  const { workspace } = Route.useRouteContext();
  const logoutMutation = useMutation(mutationOptions.identity.logout());
  return (
    <main>
      <h1 className="text-3xl font-semibold tracking-tight">
        Personal Workspace
      </h1>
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
          {logoutMutation.error && (
            <FieldError>{logoutMutation.error.message}</FieldError>
          )}
          <div>
            <Button
              variant="outline"
              disabled={logoutMutation.isPending}
              onClick={() => {
                logoutMutation.mutate(undefined, {
                  onSuccess: () => window.location.assign("/login"),
                });
              }}
            >
              {logoutMutation.isPending ? "Signing out…" : "Sign out"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
