import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { mutationOptions } from "../../mutations";
import { OperatorSetupForm } from "../forms/operator-setup-form";
import { Icon } from "../icon";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";

export function CollaborativeSetup({
  complete,
  failed,
}: {
  complete: boolean;
  failed: boolean;
}) {
  const setupMutation = useMutation(mutationOptions.identity.setup());
  if (complete) {
    return (
      <main>
        <h1 className="text-3xl font-semibold">Installation setup complete</h1>
        <Link to="/login" className="mt-6 inline-block underline">
          Sign in with GitHub
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-md">
      <Icon name="key" className="mb-4 size-7 text-primary" />
      <h1 className="text-3xl font-semibold tracking-tight">
        Claim the installation
      </h1>
      <p className="mt-3 text-sm text-muted-foreground">
        Stop Patchbay and run{" "}
        <code>
          patchbay operator setup --data-dir PATH --output PRIVATE_FILE
        </code>{" "}
        on the server. Start Patchbay again and enter the private setup code.
      </p>
      <Card className="mt-6">
        <CardContent className="space-y-5">
          <OperatorSetupForm
            id="operator-setup"
            pending={setupMutation.isPending}
            error={
              setupMutation.error?.message ??
              (failed
                ? "Setup could not be confirmed with GitHub. Check the account and private setup code, then try again."
                : undefined)
            }
            onSubmit={(input) => {
              setupMutation.mutate(input, {
                onSuccess: ({ url }) => window.location.assign(url),
              });
            }}
          />
          <Button
            type="submit"
            form="operator-setup"
            disabled={setupMutation.isPending}
            className="w-full"
          >
            {setupMutation.isPending
              ? "Opening GitHub…"
              : "Continue with GitHub"}
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
