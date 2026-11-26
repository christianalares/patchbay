import {
  workspaceInvitationIdSchema,
  workspaceRoleLabels,
} from "@patchbay/contracts";
import { useMutation } from "@tanstack/react-query";
import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { Button } from "../../../../components/ui/button";
import { Card, CardContent } from "../../../../components/ui/card";
import { FieldError } from "../../../../components/ui/field";
import { RequestResultError } from "../../../../lib/request-result";
import { mutationOptions } from "../../../../mutations";
import { queryOptions } from "../../../../queries";

export const Route = createFileRoute("/_public/invitations/$invitationId/")({
  validateSearch: (search): { github?: "failed" } => {
    return search.github === "failed" ? { github: "failed" } : {};
  },
  beforeLoad: async ({ context, params }) => {
    const parsed = workspaceInvitationIdSchema.safeParse(params);
    const invitation = parsed.success
      ? await context.queryClient.fetchQuery(
          queryOptions.invitations.inspect(parsed.data.invitationId),
        )
      : null;
    return { invitation };
  },
  errorComponent: () => {
    return (
      <p role="alert">
        The invitation could not be loaded. Reload to try again.
      </p>
    );
  },
  component: Invitation,
});

function Invitation() {
  const { invitation } = Route.useRouteContext();
  const { invitationId } = Route.useParams();
  const { github } = Route.useSearch();
  const failed = github === "failed";
  const invitationSignInMutation = useMutation(
    mutationOptions.invitations.signIn(),
  );
  const acceptInvitationMutation = useMutation(
    mutationOptions.invitations.accept(),
  );
  const acceptError = acceptInvitationMutation.error;
  const acceptErrorCode =
    acceptError instanceof RequestResultError ? acceptError.code : undefined;
  if (!invitation || acceptErrorCode === "INVITATION_UNAVAILABLE") {
    return (
      <main>
        <h1 className="text-3xl font-semibold">Invitation unavailable</h1>
        <p className="mt-3 text-muted-foreground">
          Ask a Workspace Owner or Admin for a new invitation.
        </p>
      </main>
    );
  }

  // A failed callback may leave an older signed-in session in this browser.
  const recipient =
    failed || acceptErrorCode === "INVITATION_CONSENT_REQUIRED"
      ? null
      : invitation.recipient;
  const error =
    invitationSignInMutation.error?.message ??
    acceptError?.message ??
    (failed
      ? "GitHub could not verify the recipient email. Try again with the GitHub account that has this invitation’s email verified."
      : undefined);
  return (
    <main className="mx-auto max-w-md">
      <h1 className="text-3xl font-semibold">
        {recipient
          ? `Join ${recipient.workspaceName}`
          : "Shared Workspace invitation"}
      </h1>
      <Card className="mt-6">
        <CardContent className="space-y-5">
          {recipient && (
            <dl className="space-y-2">
              <div>
                <dt className="text-sm text-muted-foreground">Role</dt>
                <dd>{workspaceRoleLabels[recipient.role]}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">
                  GitHub account
                </dt>
                <dd>@{recipient.githubLogin}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">
                  Verified email
                </dt>
                <dd>{recipient.email}</dd>
              </div>
            </dl>
          )}
          {error && <FieldError>{error}</FieldError>}
          {!recipient && (
            <p className="text-sm text-muted-foreground">
              Use the GitHub account with the verified email address this
              invitation was sent to.
            </p>
          )}
          <ClientOnly
            fallback={<p role="status">Loading invitation actions…</p>}
          >
            {recipient ? (
              <Button
                type="button"
                disabled={acceptInvitationMutation.isPending}
                onClick={() => {
                  acceptInvitationMutation.mutate(
                    { invitationId, consentId: recipient.consentId },
                    {
                      onSuccess: ({ workspaceId }) =>
                        window.location.assign(`/workspaces/${workspaceId}`),
                    },
                  );
                }}
              >
                {acceptInvitationMutation.isPending
                  ? "Accepting…"
                  : "Accept invitation"}
              </Button>
            ) : (
              <Button
                type="button"
                disabled={invitationSignInMutation.isPending}
                onClick={() => {
                  invitationSignInMutation.mutate(
                    { invitationId },
                    {
                      onSuccess: ({ url }) => window.location.assign(url),
                    },
                  );
                }}
              >
                {invitationSignInMutation.isPending
                  ? "Opening GitHub…"
                  : "Continue with GitHub"}
              </Button>
            )}
          </ClientOnly>
        </CardContent>
      </Card>
    </main>
  );
}
