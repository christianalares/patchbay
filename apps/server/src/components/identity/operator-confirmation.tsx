import type { OperatorProofPurpose } from "@patchbay/contracts";
import { tryCatch } from "@patchbay/utils";
import { type QueryClient, useMutation } from "@tanstack/react-query";
import { redirect, useHydrated } from "@tanstack/react-router";
import { mutationOptions } from "../../mutations";
import { type QueryOutput, queryOptions } from "../../queries";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import { FieldError } from "../ui/field";

export async function loadOperatorConfirmation(
  queryClient: QueryClient,
  purpose: OperatorProofPurpose,
) {
  const query = queryOptions.identity.operatorConfirmation(purpose);
  const [error, account] = await tryCatch(() => queryClient.fetchQuery(query));
  if (error || !account) {
    queryClient.removeQueries(query);
    if (error) {
      throw error;
    }
    throw redirect({ to: purpose === "setup" ? "/setup" : "/recovery" });
  }
  return { account };
}

export function OperatorConfirmationError() {
  return (
    <p role="alert">Confirmation could not be loaded. Reload to try again.</p>
  );
}

export function OperatorConfirmation({
  purpose,
  account,
}: {
  purpose: OperatorProofPurpose;
  account: NonNullable<QueryOutput["identity"]["operatorConfirmation"]>;
}) {
  const hydrated = useHydrated();
  const confirmMutation = useMutation(
    mutationOptions.identity.confirmOperator(purpose),
  );
  return (
    <main className="mx-auto max-w-md">
      <h1 className="text-3xl font-semibold tracking-tight">
        Confirm Installation Operator
      </h1>
      <Card className="mt-6">
        <CardContent className="space-y-5">
          {purpose === "setup" ? (
            <p>Link this GitHub account as Installation Operator.</p>
          ) : (
            <p>
              Replace the current Installation Operator with this GitHub
              account. Both accounts keep their existing Workspace access.
            </p>
          )}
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
            disabled={!hydrated || confirmMutation.isPending}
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
