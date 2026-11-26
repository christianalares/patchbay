import type { OperatorProofPurpose } from "@patchbay/contracts";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { mutationOptions } from "../../mutations";
import { OperatorSetupForm } from "../forms/operator-setup-form";
import { Icon } from "../icon";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";

export function OperatorProofPage({
  complete,
  failed,
  purpose,
}: {
  complete: boolean;
  failed: boolean;
  purpose: OperatorProofPurpose;
}) {
  const proofMutation = useMutation(mutationOptions.identity.setup(purpose));
  const recovering = purpose === "recovery";
  if (!recovering && complete) {
    return (
      <main>
        <h1 className="text-3xl font-semibold">Installation setup complete</h1>
        <Link to="/login" className="mt-6 inline-block underline">
          Sign in with GitHub
        </Link>
      </main>
    );
  }
  if (recovering && !complete) {
    return (
      <main>
        <h1 className="text-3xl font-semibold">Installation setup required</h1>
        <Link to="/setup" className="mt-6 inline-block underline">
          Claim this installation
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-md">
      <Icon name="key" className="mb-4 size-7 text-primary" />
      <h1 className="text-3xl font-semibold tracking-tight">
        {recovering
          ? "Recover Installation Operator access"
          : "Claim the installation"}
      </h1>
      <p className="mt-3 text-sm text-muted-foreground">
        Stop Patchbay and run{" "}
        <code>
          patchbay operator {recovering ? "recover" : "setup"} --data-dir PATH
          --output PRIVATE_FILE
        </code>{" "}
        on the server. Start Patchbay again and enter the private {purpose}{" "}
        code.
      </p>
      <Card className="mt-6">
        <CardContent className="space-y-5">
          <OperatorSetupForm
            id="operator-proof"
            label={recovering ? "Recovery code" : "Setup code"}
            pending={proofMutation.isPending}
            error={
              proofMutation.error?.message ??
              (failed
                ? `The ${purpose} code could not be confirmed with GitHub. Check the account and private code, then try again.`
                : undefined)
            }
            onSubmit={(input) => {
              proofMutation.mutate(input, {
                onSuccess: ({ url }) => window.location.assign(url),
              });
            }}
          />
          <Button
            type="submit"
            form="operator-proof"
            disabled={proofMutation.isPending}
            className="w-full"
          >
            {proofMutation.isPending
              ? "Opening GitHub…"
              : "Continue with GitHub"}
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
