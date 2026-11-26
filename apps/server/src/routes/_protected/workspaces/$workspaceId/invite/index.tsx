import { assignableInvitationRoles } from "@patchbay/contracts";
import { tryCatch } from "@patchbay/utils";
import { useMutation } from "@tanstack/react-query";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useState } from "react";
import { WorkspaceInvitationForm } from "../../../../../components/forms/workspace-invitation-form";
import {
  PageContent,
  PageFooter,
  PageHeader,
  PageTitle,
} from "../../../../../components/page";
import { Button } from "../../../../../components/ui/button";
import {
  Field,
  FieldDescription,
  FieldLabel,
} from "../../../../../components/ui/field";
import { Input } from "../../../../../components/ui/input";
import { mutationOptions } from "../../../../../mutations";

export const Route = createFileRoute(
  "/_protected/workspaces/$workspaceId/invite/",
)({
  beforeLoad: ({ context }) => {
    const { selectedWorkspace } = context;
    const roles =
      selectedWorkspace.kind === "shared"
        ? assignableInvitationRoles(selectedWorkspace.role)
        : [];
    if (roles.length === 0) {
      throw notFound();
    }
    return { inviterWorkspace: selectedWorkspace, roles };
  },
  component: InviteMember,
});

function InviteMember() {
  const { inviterWorkspace, roles } = Route.useRouteContext();
  return (
    <InvitationEditor
      key={inviterWorkspace.id}
      workspace={inviterWorkspace}
      roles={roles}
    />
  );
}

function InvitationEditor({
  workspace,
  roles,
}: {
  workspace: ReturnType<typeof Route.useRouteContext>["inviterWorkspace"];
  roles: ReturnType<typeof Route.useRouteContext>["roles"];
}) {
  const issueInvitationMutation = useMutation(
    mutationOptions.invitations.issue(),
  );
  const issued = issueInvitationMutation.data;
  return (
    <main>
      <PageContent>
        <PageHeader>
          <PageTitle>Invite member</PageTitle>
          <p className="text-sm text-muted-foreground">{workspace.name}</p>
        </PageHeader>
        {issued ? (
          <InvitationLink url={issued.url} />
        ) : (
          <WorkspaceInvitationForm
            id="workspace-invitation"
            roles={roles}
            pending={issueInvitationMutation.isPending}
            error={issueInvitationMutation.error?.message}
            onSubmit={(input) => {
              issueInvitationMutation.mutate({
                ...input,
                workspaceId: workspace.id,
              });
            }}
          />
        )}
        <PageFooter>
          <Link
            to="/workspaces/$workspaceId"
            params={{ workspaceId: workspace.id }}
            className="text-sm font-medium underline underline-offset-4"
          >
            Back to Workspace
          </Link>
          {!issued && (
            <Button
              type="submit"
              form="workspace-invitation"
              disabled={issueInvitationMutation.isPending}
            >
              {issueInvitationMutation.isPending
                ? "Creating…"
                : "Create invitation"}
            </Button>
          )}
        </PageFooter>
      </PageContent>
    </main>
  );
}

function InvitationLink({ url }: { url: string }) {
  const [copyStatus, setCopyStatus] = useState("");
  return (
    <Field>
      <FieldLabel htmlFor="invitation-link">Invitation link</FieldLabel>
      <Input
        id="invitation-link"
        value={url}
        readOnly
        aria-describedby="invitation-link-help"
      />
      <FieldDescription id="invitation-link-help">
        Share this link with the recipient. It expires in 7 days.
      </FieldDescription>
      <Button
        variant="outline"
        className="self-start"
        onClick={async () => {
          const [error] = await tryCatch(() =>
            navigator.clipboard.writeText(url),
          );
          setCopyStatus(
            error
              ? "Select and copy the invitation link above."
              : "Invitation link copied.",
          );
        }}
      >
        Copy invitation link
      </Button>
      <p role="status" className="text-sm text-muted-foreground">
        {copyStatus}
      </p>
    </Field>
  );
}
