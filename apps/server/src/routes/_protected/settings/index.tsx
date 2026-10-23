import { useMutation, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { OAuthClientManagement } from "../../../components/consumer/oauth-client-management";
import { ManagementCredentialForm } from "../../../components/forms/management-credential-form";
import { OwnerChangeForm } from "../../../components/forms/owner-change-form";
import { Button } from "../../../components/ui/button";
import { Card, CardContent } from "../../../components/ui/card";
import { Field, FieldLabel } from "../../../components/ui/field";
import { Input } from "../../../components/ui/input";
import { type MutationOutput, mutationOptions } from "../../../mutations";
import { queryOptions } from "../../../queries";

export const Route = createFileRoute("/_protected/settings/")({
  component: Settings,
  errorComponent: () => {
    return (
      <p role="alert">Settings could not be loaded. Reload to try again.</p>
    );
  },
});
function Settings() {
  const navigate = useNavigate();
  const ownerQuery = useSuspenseQuery(queryOptions.owner.current());
  const credentialsQuery = useSuspenseQuery(queryOptions.management.list());
  const createCredentialMutation = useMutation(
    mutationOptions.management.create(),
  );
  const revokeCredentialMutation = useMutation(
    mutationOptions.management.revoke(),
  );
  const changeOwnerMutation = useMutation(
    mutationOptions.management.changeOwner(),
  );
  const logoutAllMutation = useMutation(mutationOptions.management.logoutAll());
  const [issued, setIssued] = useState<
    MutationOutput["management"]["create"] | null
  >(null);
  return (
    <main className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-3 text-muted-foreground">
          Manage Owner access and the credentials used by your CLI.
        </p>
      </div>
      <OAuthClientManagement />
      <Card>
        <CardContent className="space-y-5">
          <div>
            <h2 className="text-xl font-semibold">CLI access</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Each credential has full Owner management access. Keep it private;
              revoke it separately when no longer needed.
            </p>
          </div>
          {issued ? (
            <div className="space-y-4">
              <p role="status">
                Save this credential now. It is shown only once.
              </p>
              <Field>
                <FieldLabel htmlFor="new-management-credential">
                  New Management Credential
                </FieldLabel>
                <Input
                  id="new-management-credential"
                  readOnly
                  value={issued.token}
                  autoComplete="off"
                  className="font-mono"
                />
              </Field>
              <p className="text-sm">
                Run{" "}
                <code>
                  patchbay auth login --url {locationOrigin()} --profile laptop
                </code>{" "}
                and paste the credential into its hidden prompt.
              </p>
              <Button
                onClick={() => {
                  setIssued(null);
                  createCredentialMutation.reset();
                }}
              >
                Done
              </Button>
            </div>
          ) : (
            <>
              <ManagementCredentialForm
                id="credential-create"
                pending={createCredentialMutation.isPending}
                error={createCredentialMutation.error?.message}
                onSubmit={(input) => {
                  createCredentialMutation.mutate(input, {
                    onSuccess: setIssued,
                  });
                }}
              />
              <Button
                type="submit"
                form="credential-create"
                disabled={createCredentialMutation.isPending}
              >
                {createCredentialMutation.isPending
                  ? "Creating…"
                  : "Create credential"}
              </Button>
            </>
          )}
          <div className="space-y-3">
            {credentialsQuery.data.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No CLI credentials yet.
              </p>
            )}
            {credentialsQuery.data.map((credential) => {
              const inactive =
                credential.revokedAt !== null ||
                Date.parse(credential.expiresAt) <= Date.now();
              return (
                <div
                  key={credential.id}
                  className="flex flex-wrap items-center justify-between gap-3 border-t pt-4"
                >
                  <div>
                    <h3 className="font-medium">{credential.label}</h3>
                    <p className="text-sm text-muted-foreground">
                      Expires{" "}
                      {new Date(credential.expiresAt).toLocaleDateString()} ·{" "}
                      <span>
                        {credential.revokedAt
                          ? "Revoked"
                          : inactive
                            ? "Expired"
                            : "Active"}
                      </span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Last used{" "}
                      {credential.lastUsedAt
                        ? new Date(credential.lastUsedAt).toLocaleString()
                        : "never"}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    aria-label={`Revoke ${credential.label}`}
                    disabled={inactive || revokeCredentialMutation.isPending}
                    onClick={() => {
                      revokeCredentialMutation.mutate({ id: credential.id });
                    }}
                  >
                    Revoke
                  </Button>
                </div>
              );
            })}
          </div>
          {revokeCredentialMutation.error && (
            <p role="alert">{revokeCredentialMutation.error.message}</p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="space-y-5">
          <div>
            <h2 className="text-xl font-semibold">Owner credentials</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Changing these credentials signs out this browser and every other
              Owner browser, and revokes every Management Credential. Sign in
              again afterwards.
            </p>
          </div>
          <OwnerChangeForm
            id="owner-change"
            identifier={ownerQuery.data.identifier}
            pending={changeOwnerMutation.isPending}
            error={changeOwnerMutation.error?.message}
            onSubmit={(input) => {
              changeOwnerMutation.mutate(input, {
                onSuccess: () => {
                  void navigate({ to: "/login" });
                },
              });
            }}
          />
          <Button
            type="submit"
            form="owner-change"
            disabled={changeOwnerMutation.isPending}
          >
            {changeOwnerMutation.isPending
              ? "Changing…"
              : "Change Owner credentials"}
          </Button>
          <div className="border-t pt-5">
            <p className="mb-3 text-sm text-muted-foreground">
              Sign out every browser while keeping CLI credentials active.
            </p>
            <Button
              variant="outline"
              disabled={logoutAllMutation.isPending}
              onClick={() => {
                logoutAllMutation.mutate(undefined, {
                  onSuccess: () => {
                    void navigate({ to: "/login" });
                  },
                });
              }}
            >
              {logoutAllMutation.isPending
                ? "Signing out…"
                : "Sign out all browsers"}
            </Button>
            {logoutAllMutation.error && (
              <p role="alert">{logoutAllMutation.error.message}</p>
            )}
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
function locationOrigin() {
  return typeof window === "undefined" ? "YOUR_ORIGIN" : window.location.origin;
}
