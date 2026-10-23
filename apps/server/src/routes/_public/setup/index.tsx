import { useMutation, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { OwnerSetupForm } from "../../../components/forms/owner-setup-form";
import { Icon } from "../../../components/icon";
import { Button } from "../../../components/ui/button";
import { Card, CardContent } from "../../../components/ui/card";
import { mutationOptions } from "../../../mutations";
import { queryOptions } from "../../../queries";

export const Route = createFileRoute("/_public/setup/")({
  component: OwnerSetup,
});
function OwnerSetup() {
  const statusQuery = useSuspenseQuery(queryOptions.installation.status());
  const navigate = useNavigate();
  const setupOwnerMutation = useMutation(mutationOptions.owner.setup());
  if (statusQuery.data.setup === "complete") {
    return (
      <main>
        <h1 className="text-3xl font-semibold">Owner setup complete</h1>
        <p className="mt-4">This installation already has an Owner.</p>
        <Link to="/login" className="mt-6 inline-block underline">
          Sign in
        </Link>
      </main>
    );
  }
  return (
    <main className="mx-auto max-w-md">
      <Icon name="key" className="mb-4 size-7 text-primary" />
      <h1 className="text-3xl font-semibold tracking-tight">
        Create the Owner
      </h1>
      <p className="mt-3 text-sm text-muted-foreground">
        On the server, stop Patchbay and run{" "}
        <code>
          patchbay owner bootstrap --data-dir PATH --output PRIVATE_FILE
        </code>
        . Start it again and enter the private code below. Terminal setup is
        also available with <code>patchbay owner setup</code>.
      </p>
      <Card className="mt-6">
        <CardContent className="space-y-5">
          <p className="text-sm text-muted-foreground">
            Use an email-shaped identifier and a password of 15–128 characters.
            No email is sent.
          </p>
          <OwnerSetupForm
            id="owner-setup"
            defaults={{ code: "", identifier: "", password: "" }}
            pending={setupOwnerMutation.isPending}
            error={setupOwnerMutation.error?.message}
            onSubmit={(input) => {
              return setupOwnerMutation.mutate(input, {
                onSuccess: () => {
                  void navigate({ to: "/login" });
                },
              });
            }}
          />
          <Button
            type="submit"
            form="owner-setup"
            disabled={setupOwnerMutation.isPending}
            className="w-full"
          >
            {setupOwnerMutation.isPending ? "Creating Owner…" : "Create Owner"}
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
