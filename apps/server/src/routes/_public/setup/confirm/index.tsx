import { tryCatch } from "@patchbay/utils";
import { useMutation } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { Button } from "../../../../components/ui/button";
import { Card, CardContent } from "../../../../components/ui/card";
import { FieldError } from "../../../../components/ui/field";
import { mutationOptions } from "../../../../mutations";
import { queryOptions } from "../../../../queries";

export const Route = createFileRoute("/_public/setup/confirm/")({
  beforeLoad: async ({ context }) => {
    const query = queryOptions.identity.operatorConfirmation();
    const [error, account] = await tryCatch(() => {
      return context.queryClient.fetchQuery(query);
    });
    if (error || !account) {
      context.queryClient.removeQueries(query);
      if (error) {
        throw error;
      }
      throw redirect({ to: "/setup" });
    }
    return { account };
  },
  errorComponent: () => {
    return (
      <p role="alert">
        Setup confirmation could not be loaded. Reload to try again.
      </p>
    );
  },
  component: OperatorConfirmation,
});

function OperatorConfirmation() {
  const { account } = Route.useRouteContext();
  const confirmMutation = useMutation(
    mutationOptions.identity.confirmOperator(),
  );
  return (
    <main className="mx-auto max-w-md">
      <h1 className="text-3xl font-semibold tracking-tight">
        Confirm Installation Operator
      </h1>
      <Card className="mt-6">
        <CardContent className="space-y-5">
          <p>Link this GitHub account as Installation Operator.</p>
          <dl className="space-y-2">
            <div>
              <dt className="text-sm text-muted-foreground">GitHub account</dt>
              <dd>@{account.githubLogin}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Email</dt>
              <dd>{account.email}</dd>
            </div>
          </dl>
          {confirmMutation.error && (
            <FieldError>{confirmMutation.error.message}</FieldError>
          )}
          <Button
            type="button"
            className="w-full"
            disabled={confirmMutation.isPending}
            onClick={() => {
              confirmMutation.mutate(
                { githubAccountId: account.githubAccountId },
                { onSuccess: () => window.location.assign("/workspaces") },
              );
            }}
          >
            {confirmMutation.isPending
              ? "Confirming…"
              : "Confirm Installation Operator"}
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
