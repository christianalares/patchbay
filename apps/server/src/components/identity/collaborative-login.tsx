import { useMutation } from "@tanstack/react-query";
import { Link, useHydrated } from "@tanstack/react-router";
import { mutationOptions } from "../../mutations";
import { Icon } from "../icon";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import { FieldError } from "../ui/field";

export function CollaborativeLogin({
  setupRequired,
  error,
}: {
  setupRequired: boolean;
  error?: "failed" | "signup-closed" | undefined;
}) {
  const hydrated = useHydrated();
  const loginMutation = useMutation(mutationOptions.identity.login());
  const errorMessage =
    loginMutation.error?.message ??
    {
      failed:
        "GitHub sign-in could not be completed. Check your GitHub account and try again.",
      "signup-closed":
        "Public signup is closed. Existing users can sign in with their linked GitHub account.",
    }[error ?? "failed"];

  return (
    <main className="mx-auto max-w-md">
      <Icon name="shield" className="mb-4 size-7 text-primary" />
      <h1 className="text-3xl font-semibold tracking-tight">
        Sign in to Patchbay
      </h1>
      <Card className="mt-6">
        <CardContent className="space-y-5">
          {(error || loginMutation.error) && (
            <FieldError>{errorMessage}</FieldError>
          )}
          <Button
            type="button"
            className="w-full"
            disabled={!hydrated || loginMutation.isPending}
            onClick={() => {
              loginMutation.mutate(undefined, {
                onSuccess: ({ url }) => window.location.assign(url),
              });
            }}
          >
            {loginMutation.isPending
              ? "Opening GitHub…"
              : "Sign in with GitHub"}
          </Button>
          {setupRequired ? (
            <Link to="/setup" className="block text-sm underline">
              Claim this installation
            </Link>
          ) : (
            <Link to="/recovery" className="block text-sm underline">
              Recover Installation Operator access
            </Link>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
