import { useMutation } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { Button } from "../../../../components/ui/button";
import { Card, CardContent } from "../../../../components/ui/card";
import { FieldError } from "../../../../components/ui/field";
import { mutationOptions } from "../../../../mutations";
import { serverFns } from "../../../../server-fns";

export const Route = createFileRoute("/_public/setup/confirm/")({
  loader: async () => {
    const account = await serverFns.identity.operatorConfirmation();
    if (!account) {
      throw redirect({ to: "/setup" });
    }
    return account;
  },
  component: OperatorConfirmation,
});

function OperatorConfirmation() {
  const account = Route.useLoaderData();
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
