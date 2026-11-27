import {
  canAutomaticallyConfigureOAuth,
  publicOAuthSetup,
} from "@patchbay/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { connectionAccessDenied } from "../../lib/connection-workspace";
import { mutationOptions } from "../../mutations";
import { type QueryOutput, queryOptions } from "../../queries";
import { inputValidators } from "../../server-fns";
import { OAuthAppForm } from "../forms/oauth-app-form";
import { UpstreamOAuthForm } from "../forms/upstream-oauth-form";
import {
  PageContent,
  PageDescription,
  PageFooter,
  PageHeader,
  PageTitle,
} from "../page";
import { Button } from "../ui/button";
import {
  useConnectionRoutes,
  useConnectionWorkspace,
} from "./connection-workspace";
import { GoogleAppHelp } from "./google-app-help";
import { OAuthGuidance } from "./oauth-guidance";
import { SlackAppHelp } from "./slack-app-help";

function RefreshAvailability({ available }: { available: boolean }) {
  return (
    <p>
      Refresh token:{" "}
      {available
        ? "Available"
        : "Not returned; access-token lifetime only. Reconnect before unattended use."}
    </p>
  );
}

export function UpstreamOAuthManager({
  id,
  attemptId = "",
  authorizationError,
}: {
  id: string;
  attemptId?: string;
  authorizationError?: string;
}) {
  const navigate = useNavigate();
  const scope = useConnectionWorkspace();
  const routes = useConnectionRoutes();
  const [formVersion, setFormVersion] = useState(0);
  const installationAppMode = useRef<boolean | null>(null);
  const draftView = useRef<{
    connection: QueryOutput["connections"]["inspect"];
    setup: QueryOutput["connections"]["oauthStatus"];
  } | null>(null);
  const configurationDraft = useRef<{
    revision: number;
    setupJson: string;
    clientId: string;
  } | null>(null);
  const guidanceQuery = useQuery(
    queryOptions.upstreamOAuth.guidance(id, scope),
  );
  const guidanceMutation = useMutation(
    mutationOptions.upstreamOAuth.guidance(scope),
  );
  const connectionQuery = useQuery(queryOptions.connections.inspect(id, scope));
  const setupQuery = useQuery(queryOptions.connections.oauthStatus(id, scope));
  const previewQuery = useQuery(
    queryOptions.upstreamOAuth.preview(id, attemptId, scope),
  );
  const configureOptions = mutationOptions.connections.configureOAuth(scope);
  const configureMutation = useMutation({
    ...configureOptions,
    onSuccess: async (saved, ...args) => {
      await configureOptions.onSuccess?.(saved, ...args);
      installationAppMode.current = !!saved.appRegistration;
      draftView.current = null;
      configurationDraft.current = {
        revision: saved.revision,
        setupJson: JSON.stringify(
          saved.configured ? saved.setup : saved.suggestedSetup,
          null,
          2,
        ),
        clientId: saved.configured ? (saved.clientId ?? "") : "",
      };
      setFormVersion((version) => version + 1);
    },
  });
  const startMutation = useMutation(mutationOptions.upstreamOAuth.start(scope));
  const confirmMutation = useMutation(
    mutationOptions.upstreamOAuth.confirm(scope),
  );
  const cancelMutation = useMutation(
    mutationOptions.upstreamOAuth.cancel(scope),
  );
  const disconnectMutation = useMutation(
    mutationOptions.upstreamOAuth.disconnect(scope),
  );
  const connection = connectionQuery.data;
  const setup = setupQuery.data;
  if (!draftView.current && connection && setup) {
    draftView.current = { connection, setup };
  }
  const formConnection = draftView.current?.connection;
  const formSetup = draftView.current?.setup;
  const callback =
    setup?.callback ??
    guidanceQuery.data?.saved?.callback ??
    guidanceQuery.data?.applied?.callback;
  const oauthSetup = formSetup?.configured
    ? formSetup.setup
    : formSetup?.suggestedSetup;
  const automaticOAuth =
    !!formConnection?.catalog &&
    canAutomaticallyConfigureOAuth(formConnection?.adapter, oauthSetup);
  const googleApp =
    formConnection?.catalog?.applied.origin === "bundled" &&
    ["gmail", "calendar"].includes(formConnection.catalog.applied.providerId);
  const slackApp =
    !!formConnection?.catalog &&
    (oauthSetup?.tokenResponseProfile === "slack-user" ||
      oauthSetup?.tokenResponseProfile === "slack-user-rfc");
  const simpleApp = googleApp || slackApp;
  const slackWebApi = slackApp && formConnection?.adapter === "openapi";
  const appName = slackApp ? "Slack" : "Google";
  if (installationAppMode.current === null && setup) {
    installationAppMode.current = !!setup.appRegistration;
  }
  // A background default change must not unmount an unfinished app form.
  const installationSlackApp =
    installationAppMode.current && formSetup?.installationAppSupported
      ? formSetup.appRegistration
      : null;
  const preview = previewQuery.data;
  const pending =
    guidanceMutation.isPending ||
    configureMutation.isPending ||
    startMutation.isPending ||
    confirmMutation.isPending ||
    cancelMutation.isPending ||
    disconnectMutation.isPending;
  const error =
    guidanceMutation.error ??
    guidanceQuery.error ??
    connectionQuery.error ??
    setupQuery.error ??
    (attemptId ? previewQuery.error : null) ??
    startMutation.error ??
    confirmMutation.error ??
    cancelMutation.error ??
    disconnectMutation.error;
  const denied =
    scope &&
    [
      guidanceQuery.error,
      connectionQuery.error,
      setupQuery.error,
      previewQuery.error,
      error,
    ].find(connectionAccessDenied);
  if (denied) {
    draftView.current = null;
    configurationDraft.current = null;
    installationAppMode.current = null;
    return <p role="alert">{denied.message}</p>;
  }

  const defaults = {
    setupJson: JSON.stringify(
      formSetup?.configured
        ? formSetup.setup
        : (formSetup?.suggestedSetup ?? {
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
            clientAuthMethod: "client_secret_post",
            scopes: [],
          }),
      null,
      2,
    ),
  };
  if (!configurationDraft.current && formSetup) {
    configurationDraft.current = {
      revision: formSetup.revision,
      setupJson: defaults.setupJson,
      clientId: formSetup.configured ? (formSetup.clientId ?? "") : "",
    };
  }
  return (
    <PageContent>
      <PageHeader>
        <PageTitle>
          {attemptId
            ? "Confirm upstream account"
            : `Connect ${connection?.name ?? "Connection"}`}
        </PageTitle>
        <PageDescription>
          {attemptId
            ? "Review the newly authorized grant before replacing this Connection's working credentials."
            : automaticOAuth || installationSlackApp
              ? "Sign in at the provider and choose the workspace for this connection."
              : scope
                ? "Configure the upstream app, then authorize it for this Connection."
                : "Configure the upstream app, then authorize this Connection in your Owner browser session."}
        </PageDescription>
      </PageHeader>
      {scope && !attemptId && (
        <p className="text-sm text-muted-foreground">
          OAuth endpoints for Workspace Connections must use public HTTPS
          destinations.
        </p>
      )}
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
              {!scope &&
                "Broader grants never expand Access Group permissions. "}
              The provider may share grants across apps and accounts. Disconnect
              removes local access. To revoke provider access, use the
              provider's account settings.
            </p>
            <RefreshAvailability available={preview.refreshTokenAvailable} />
            <p>
              Expiry:{" "}
              {preview.expiresAt === null
                ? "Not reported; lifetime is unknown"
                : new Date(preview.expiresAt).toISOString()}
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
        <div className="min-w-0 space-y-5">
          {installationSlackApp && (
            <section
              className="space-y-2 rounded border p-3 text-sm"
              aria-label="Installation Slack app"
            >
              <h2 className="font-medium">
                Slack app configured for this installation
              </h2>
              <p>
                New workspace Connections reuse this app. Each Connection
                authorizes its own Slack workspace and user.
              </p>
              <p>Client ID: {installationSlackApp.clientId}</p>
              {setup.configured &&
                setup.clientId !== installationSlackApp.clientId && (
                  <p>
                    This Connection keeps its existing app binding:{" "}
                    {setup.clientId}.
                  </p>
                )}
              <Link
                to="/connections/slack-app"
                search={{ connection: id }}
                className="underline"
              >
                Manage Slack app
              </Link>
            </section>
          )}
          {simpleApp && !installationSlackApp && (
            <>
              {googleApp && <GoogleAppHelp />}
              {slackWebApi && (
                <SlackAppHelp
                  callback={callback}
                  scopes={oauthSetup?.scopes ?? []}
                />
              )}
              <p className="text-sm">
                {slackApp
                  ? slackWebApi
                    ? "Register this exact redirect URL in your Slack app:"
                    : "Create an internal Slack app, add the required User Token Scopes, and register this redirect URL:"
                  : "Create a web application in Google Cloud and add this redirect URL:"}
              </p>
              <p className="break-all rounded border p-3 text-sm">{callback}</p>
              <OAuthAppForm
                key={formVersion}
                id="oauth-app-setup"
                providerName={appName}
                publicClient={oauthSetup?.clientAuthMethod === "none"}
                clientId={configurationDraft.current?.clientId ?? ""}
                pending={pending}
                error={configureMutation.error?.message}
                onSubmit={(fields) => {
                  const value: unknown = JSON.parse(
                    configurationDraft.current?.setupJson ?? defaults.setupJson,
                  );
                  const base =
                    inputValidators.connections.configureOAuth.shape.setup.parse(
                      value,
                    );
                  configureMutation.mutate({
                    id,
                    revision:
                      configurationDraft.current?.revision ??
                      connection.revision,
                    setup: { ...base, ...fields },
                  });
                }}
              />
            </>
          )}
          <details
            open={simpleApp || automaticOAuth ? undefined : true}
            className="space-y-4"
          >
            <summary className="cursor-pointer text-sm">
              Setup help and account details
            </summary>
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
                    <RefreshAvailability
                      available={setup.grant.refreshTokenAvailable}
                    />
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
            {guidanceQuery.data?.applied && (
              <OAuthGuidance
                guide={guidanceQuery.data.applied}
                title="Active applied setup"
              />
            )}
            {guidanceQuery.data?.saved && (
              <OAuthGuidance
                guide={guidanceQuery.data.saved}
                title="Saved app setup — review before authorization"
              />
            )}
            {guidanceMutation.data && (
              <OAuthGuidance
                guide={guidanceMutation.data}
                title="Last submitted draft preview"
              />
            )}
            {!setup.configured && !automaticOAuth && (
              <p className="text-sm">
                State: missing-app-details. Preview your app binding to obtain
                its callback before registration.
              </p>
            )}
          </details>
          <details
            open={simpleApp || automaticOAuth ? undefined : true}
            className="space-y-4"
          >
            <summary className="cursor-pointer text-sm">
              Advanced OAuth setup
            </summary>
            <UpstreamOAuthForm
              key={formVersion}
              id="upstream-oauth-setup"
              defaults={{
                setupJson:
                  configurationDraft.current?.setupJson ?? defaults.setupJson,
              }}
              pending={pending}
              error={configureMutation.error?.message}
              onSubmit={({ setupJson }, action) => {
                const value: unknown = JSON.parse(setupJson);
                const configured =
                  inputValidators.connections.configureOAuth.shape.setup.parse(
                    value,
                  );
                if (action === "preview") {
                  guidanceMutation.mutate({
                    id,
                    revision:
                      configurationDraft.current?.revision ??
                      connection.revision,
                    setup: publicOAuthSetup(configured),
                  });
                  return;
                }
                configureMutation.mutate({
                  id,
                  revision:
                    configurationDraft.current?.revision ?? connection.revision,
                  setup: configured,
                });
              }}
            />
            {(simpleApp || automaticOAuth) && (
              <Button
                type="submit"
                form="upstream-oauth-setup"
                disabled={pending}
              >
                Save advanced app setup
              </Button>
            )}
          </details>
        </div>
      )}
      {error && <p role="alert">{error.message}</p>}
      {!error && authorizationError && <p role="alert">{authorizationError}</p>}
      <PageFooter className="flex-wrap">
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
                      return navigate(routes.details(id));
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
                        return navigate(routes.details(id));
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
                return navigate(routes.details(id));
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
                        return navigate(routes.details(id));
                      },
                    },
                  );
                }}
              >
                Disconnect locally
              </Button>
            )}
            {!automaticOAuth && !installationSlackApp && (
              <Button
                type="submit"
                form={simpleApp ? "oauth-app-setup" : "upstream-oauth-setup"}
                disabled={pending}
              >
                Save app setup
              </Button>
            )}
            <Button
              disabled={
                pending ||
                (!setup?.configured &&
                  !automaticOAuth &&
                  !installationSlackApp) ||
                !connection
              }
              onClick={() => {
                if (connection) {
                  startMutation.mutate(
                    {
                      id,
                      revision: connection.revision,
                      ...(!setup?.configured && installationSlackApp
                        ? {
                            appRegistrationRevision:
                              installationSlackApp.revision,
                          }
                        : {}),
                    },
                    {
                      onSuccess: (attempt) => {
                        window.location.assign(attempt.authorizationUrl);
                      },
                    },
                  );
                }
              }}
            >
              {automaticOAuth
                ? `Sign in to ${connection?.providerName}`
                : "Authorize / reconnect"}
            </Button>
          </>
        )}
      </PageFooter>
    </PageContent>
  );
}
