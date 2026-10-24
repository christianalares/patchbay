import { useMutation, useQuery } from "@tanstack/react-query";
import { mutationOptions } from "../../mutations";
import { modals } from "../../overlays";
import { queryOptions } from "../../queries";
import { inputValidators } from "../../server-fns";
import { UpstreamOAuthForm } from "../forms/upstream-oauth-form";
import { Button } from "../ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";

export function UpstreamOAuthManager({
  id,
  attemptId = "",
}: {
  id: string;
  attemptId?: string;
}) {
  const connectionQuery = useQuery(queryOptions.connections.inspect(id));
  const setupQuery = useQuery(queryOptions.connections.oauthStatus(id));
  const previewQuery = useQuery(
    queryOptions.upstreamOAuth.preview(id, attemptId),
  );
  const configureMutation = useMutation(
    mutationOptions.connections.configureOAuth(),
  );
  const startMutation = useMutation(mutationOptions.upstreamOAuth.start());
  const confirmMutation = useMutation(mutationOptions.upstreamOAuth.confirm());
  const cancelMutation = useMutation(mutationOptions.upstreamOAuth.cancel());
  const disconnectMutation = useMutation(
    mutationOptions.upstreamOAuth.disconnect(),
  );
  const connection = connectionQuery.data;
  const setup = setupQuery.data;
  const preview = previewQuery.data;
  const pending =
    configureMutation.isPending ||
    startMutation.isPending ||
    confirmMutation.isPending ||
    cancelMutation.isPending ||
    disconnectMutation.isPending;
  const error =
    connectionQuery.error ??
    setupQuery.error ??
    (attemptId ? previewQuery.error : null) ??
    configureMutation.error ??
    startMutation.error ??
    confirmMutation.error ??
    cancelMutation.error ??
    disconnectMutation.error;
  const defaults = {
    setupJson: JSON.stringify(
      setup?.configured
        ? setup.setup
        : {
            appId: "my-app",
            issuer: "https://issuer.example",
            metadataEndpoint: {
              url: "https://issuer.example/.well-known/oauth-authorization-server",
              network: "public",
            },
            authorizationEndpoint: {
              url: "https://issuer.example/authorize",
              network: "public",
            },
            tokenEndpoint: {
              url: "https://issuer.example/token",
              network: "public",
            },
            ...(connection?.adapter === "remote-mcp"
              ? {
                  resourceMetadataEndpoint: {
                    url: "https://service.example/.well-known/oauth-protected-resource",
                    network: "public",
                  },
                }
              : {}),
            clientId: "",
            clientSecret: "",
            clientAuthMethod: "client_secret_post",
            scopes: [],
          },
      null,
      2,
    ),
  };
  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>
          {attemptId
            ? "Confirm upstream account"
            : `Upstream OAuth — ${connection?.name ?? "Connection"}`}
        </DialogTitle>
        <DialogDescription>
          {attemptId
            ? "Review the newly authorized grant before replacing this Connection's working credentials."
            : "Configure the upstream app, then authorize this Connection in your Owner browser session."}
        </DialogDescription>
      </DialogHeader>
      {!connection || !setup ? (
        <p role="status">Loading OAuth setup…</p>
      ) : attemptId ? (
        preview && (
          <div className="space-y-4 break-words text-sm">
            <p className="font-medium">{preview.account}</p>
            <p>
              The provider supplied no verified account identity. Confirm that
              you selected the intended account at the provider. Your Connection
              name does not verify identity.
            </p>
            <dl className="space-y-3">
              <div>
                <dt className="text-muted-foreground">Connection</dt>
                <dd>{connection.name}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Resource</dt>
                <dd className="break-all">
                  {preview.resource ??
                    "No audience/resource indicator configured"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Returned scopes</dt>
                <dd>{preview.scopes?.join(", ") ?? "Not reported"}</dd>
              </div>
            </dl>
            <p>
              Broader grants never expand Access Group permissions. The provider
              may share grants across apps/accounts; disconnect removes local
              access and does not revoke provider access.
            </p>
            {preview.requiredScopesMissing && (
              <p role="alert">
                Required scopes are missing. Cancel and authorize again with the
                required access.
              </p>
            )}
          </div>
        )
      ) : (
        <div className="space-y-5">
          {setup.configured && (
            <div className="space-y-3 break-all text-sm">
              <p>Account identity: unverified</p>
              <p>Callback: {setup.callback}</p>
              <p>Client ID: {setup.clientId}</p>
              <p>
                Required scopes:{" "}
                {setup.requiredScopes.join(", ") || "None configured"}
              </p>
              {setup.grant && (
                <>
                  <p>
                    Returned scopes:{" "}
                    {setup.grant.reportedScopes?.join(", ") ?? "Not reported"}
                  </p>
                  <p>
                    Expiry:{" "}
                    {setup.grant.expiresAt === null
                      ? "Not reported; lifetime is unknown"
                      : new Date(setup.grant.expiresAt).toISOString()}
                  </p>
                </>
              )}
              <p>{setup.coupling}</p>
            </div>
          )}
          <UpstreamOAuthForm
            key={setup.revision}
            id="upstream-oauth-setup"
            defaults={defaults}
            pending={pending}
            error={undefined}
            onSubmit={({ setupJson }) => {
              const value: unknown = JSON.parse(setupJson);
              const configured =
                inputValidators.connections.configureOAuth.shape.setup.parse(
                  value,
                );
              configureMutation.mutate({
                id,
                revision: connection.revision,
                setup: configured,
              });
            }}
          />
        </div>
      )}
      {error && <p role="alert">{error.message}</p>}
      <DialogFooter className="flex-wrap">
        {attemptId ? (
          <>
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => {
                return cancelMutation.mutate(
                  { id, attemptId },
                  {
                    onSuccess: () => {
                      return modals.replaceWithModal("connectionInspector", {
                        id,
                      });
                    },
                  },
                );
              }}
            >
              Cancel authorization
            </Button>
            <Button
              disabled={pending || !preview || preview.requiredScopesMissing}
              onClick={() => {
                if (connection) {
                  confirmMutation.mutate(
                    {
                      id,
                      attemptId,
                      revision: connection.revision,
                      confirmUnverifiedAccount: true,
                    },
                    {
                      onSuccess: () => {
                        return modals.replaceWithModal("connectionInspector", {
                          id,
                        });
                      },
                    },
                  );
                }
              }}
            >
              Confirm and use this account
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => {
                return modals.replaceWithModal("connectionInspector", { id });
              }}
            >
              Back
            </Button>
            {connection?.credential.configured && (
              <Button
                variant="destructive"
                disabled={pending}
                onClick={() => {
                  return disconnectMutation.mutate(
                    { id, revision: connection.revision },
                    {
                      onSuccess: () => {
                        return modals.replaceWithModal("connectionInspector", {
                          id,
                        });
                      },
                    },
                  );
                }}
              >
                Disconnect locally
              </Button>
            )}
            <Button
              type="submit"
              form="upstream-oauth-setup"
              disabled={pending}
            >
              Save app setup
            </Button>
            <Button
              disabled={pending || !setup?.configured || !connection}
              onClick={() => {
                if (connection) {
                  startMutation.mutate(
                    { id, revision: connection.revision },
                    {
                      onSuccess: (attempt) => {
                        window.location.assign(attempt.authorizationUrl);
                      },
                    },
                  );
                }
              }}
            >
              Authorize / reconnect
            </Button>
          </>
        )}
      </DialogFooter>
    </DialogContent>
  );
}
