import { useMutation, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { SlackAppSettings } from "../../../components/connections/slack-app-settings";
import { OAuthClientManagement } from "../../../components/consumer/oauth-client-management";
import { ManagementCredentialForm } from "../../../components/forms/management-credential-form";
import { OwnerChangeForm } from "../../../components/forms/owner-change-form";
import { RecoveryReview } from "../../../components/recovery/recovery-review";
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
  const backupQuery = useSuspenseQuery(queryOptions.backup.status());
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
          Your email, password, and installation settings.
        </p>
      </div>
      <RecoveryReview report={backupQuery.data.repairs} />
      <Card>
        <CardContent className="space-y-5">
          <div>
            <h2 className="text-xl font-semibold">Email and password</h2>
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
      <SlackAppSettings />
      <details className="space-y-4 rounded-lg border p-4">
        <summary className="cursor-pointer font-medium">
          CLI access and advanced client setup
        </summary>
        <Card>
          <CardContent className="space-y-5">
            <div>
              <h2 className="text-xl font-semibold">CLI access</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Each credential has full Owner management access. Keep it
                private; revoke it separately when no longer needed.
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
                    patchbay auth login --url {backupQuery.data.origin}{" "}
                    --profile laptop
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
        <OAuthClientManagement />
      </details>
      <details className="space-y-4 rounded-lg border p-4">
        <summary className="cursor-pointer font-medium">
          Backup and restore
        </summary>
        <Card>
          <CardContent className="space-y-4">
            <h2 className="text-xl font-semibold">
              Encrypted installation backup
            </h2>
            <p role="status" className="text-sm text-muted-foreground">
              {backupQuery.data.busy
                ? "An export is in progress."
                : "Encrypted CLI export is available."}{" "}
              Format {backupQuery.data.formatVersion} · Patchbay{" "}
              {backupQuery.data.producerVersion}.
            </p>
            <p className="text-sm">
              Enroll a Management Credential in CLI access below, then run:
            </p>
            <pre className="max-w-full overflow-x-auto rounded-md bg-muted p-3 text-xs">
              <code>
                patchbay backup export --url {backupQuery.data.origin} --profile
                laptop --output NEW_PRIVATE_FILE
              </code>
            </pre>
            <p className="text-sm text-muted-foreground">
              Choose a new file in an owned private directory. The CLI prompts
              for your current Owner password and a separate backup secret. Both
              are hidden; the backup secret is confirmed. For scripts, use
              separate private --password-file and --backup-secret-file inputs.
              Secrets never belong in arguments or environment variables.
            </p>
            <p className="text-sm text-muted-foreground">
              No backup secret reset or escrow is available. Keep a strong
              unique secret separately from the encrypted artifact; losing
              either prevents recovery. Each online start is limited to once per
              minute.
            </p>
            <p className="text-sm text-muted-foreground">
              Export briefly pauses new credential and configuration changes and
              tool handoffs while taking a committed snapshot. The receipt
              records its snapshot time. Provider effects and token rotations
              outside that committed boundary cannot be rolled back; Activity
              may finish after the snapshot.
            </p>
            <p className="text-sm text-muted-foreground">
              For a large or busy installation, stop its server and run{" "}
              <code>
                patchbay backup export --data-dir PATH --output NEW_PRIVATE_FILE
              </code>{" "}
              on its host. The private installation lock prevents simultaneous
              ownership.
            </p>
            <p className="text-sm text-muted-foreground">
              Every restore requires fresh Owner and consumer authority, Access
              Group review, provider reconnection or credential review, and
              catalog trust review. Moving origins also needs new client targets
              and provider callback registration. Restore locally with{" "}
              <code>
                patchbay backup restore --input FILE --data-dir
                NEW_ABSOLUTE_PATH --origin URL
              </code>
              , then start that directory and complete Recovery review below.
              Keep the original private installation and your backup secret
              safe.
            </p>
          </CardContent>
        </Card>
      </details>
    </main>
  );
}
