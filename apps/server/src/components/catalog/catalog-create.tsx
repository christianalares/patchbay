import {
  canAutomaticallyConfigureOAuth,
  teamCredentialControlInput,
} from "@patchbay/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useContext, useState } from "react";
import { workspaceAccessDenied } from "../../lib/connection-workspace";
import { mutationOptions } from "../../mutations";
import { type QueryOutput, queryOptions } from "../../queries";
import {
  ConnectionDestination,
  ConnectionWorkspaceContext,
  useConnectionRoutes,
  useConnectionWorkspace,
} from "../connections/connection-workspace";
import { CatalogCreateForm } from "../forms/catalog-create-form";
import {
  PageContent,
  PageDescription,
  PageFooter,
  PageHeader,
  PageTitle,
} from "../page";
import { ProviderLogo } from "../provider-logo";
import { Button } from "../ui/button";
import { CatalogGuidance } from "./catalog-guidance";
export function CatalogCreate({
  provider,
  setupId,
  simple = false,
}: {
  provider: QueryOutput["catalog"]["browse"]["providers"][number];
  setupId: string;
  simple?: boolean;
}) {
  const navigate = useNavigate();
  const scope = useConnectionWorkspace();
  const shared = useContext(ConnectionWorkspaceContext)?.kind === "shared";
  const routes = useConnectionRoutes();
  const preview = useMutation(mutationOptions.catalog.createPreview(scope));
  const create = useMutation(mutationOptions.catalog.create(scope));
  const start = useMutation(mutationOptions.upstreamOAuth.start(scope));
  const setup = provider.setups.find((setup) => setup.id === setupId);
  const authentication = setup?.authentication;
  const slackWebApi =
    !scope &&
    provider.origin === "bundled" &&
    provider.providerId === "slack" &&
    setupId === "web-api";
  const slackAppQuery = useQuery({
    ...queryOptions.connections.slackApp(),
    enabled: slackWebApi,
  });
  const [reviewedSlackApp, setReviewedSlackApp] =
    useState<QueryOutput["connections"]["slackApp"]>(null);
  const installationSlackApp = slackWebApi
    ? preview.data
      ? reviewedSlackApp
      : slackAppQuery.data
    : null;
  const automaticOAuth = canAutomaticallyConfigureOAuth(
    preview.data?.resolved.adapter,
    preview.data?.resolved.oauth,
  );
  const directOAuth = automaticOAuth || !!installationSlackApp;
  const pending =
    preview.isPending ||
    create.isPending ||
    start.isPending ||
    (slackWebApi && slackAppQuery.data === undefined);
  const denied =
    scope &&
    [preview.error, create.error, start.error].find(workspaceAccessDenied);
  if (denied) {
    return <p role="alert">{denied.message}</p>;
  }
  return (
    <PageContent>
      <PageHeader>
        <ProviderLogo
          providerId={
            provider.origin === "bundled" ? provider.providerId : undefined
          }
          className="mb-4 size-14"
        />
        <ConnectionDestination />
        <PageTitle>
          {simple ? "Connect" : "Create from"} {provider.name}
        </PageTitle>
        <PageDescription>
          {simple
            ? authentication === "oauth-code"
              ? "Continue to sign in to your account and approve access."
              : authentication === "none"
                ? "Add this app without a token or sign-in."
                : "Paste your API key or access token. Its permissions determine which resources this Connection can use."
            : "Review the destination and account access before creating this connection."}
        </PageDescription>
      </PageHeader>
      {simple && (
        <p className="rounded-xl border bg-card p-4 text-sm leading-relaxed">
          {provider.summary}
        </p>
      )}
      {slackWebApi && slackAppQuery.isPending && (
        <p role="status">Loading Slack app setup…</p>
      )}
      {slackWebApi && slackAppQuery.error && (
        <div role="alert">
          <p>Slack app setup could not be loaded.</p>
          <Button
            variant="outline"
            onClick={() => void slackAppQuery.refetch()}
          >
            Retry
          </Button>
        </div>
      )}
      {simple && installationSlackApp && (
        <section className="space-y-2 rounded-xl border bg-card p-4 text-sm">
          <p>Slack app is configured for this installation.</p>
          <p className="text-muted-foreground">
            Sign in and choose your workspace. Workspace approval rules still
            apply.
          </p>
          <Link to="/connections/slack-app" className="underline">
            Manage Slack app
          </Link>
        </section>
      )}
      {simple &&
        !installationSlackApp &&
        setup &&
        setup.prerequisites.length > 0 && (
          <aside
            className="space-y-2 rounded-xl border bg-card p-4 text-sm leading-relaxed"
            aria-label="Before connecting"
          >
            <h2 className="font-medium">Before connecting</h2>
            {setup.prerequisites.map((text) => (
              <p key={text} className="text-muted-foreground">
                {text}
              </p>
            ))}
          </aside>
        )}
      {simple &&
        provider.origin === "bundled" &&
        provider.providerId === "slack" && (
          <details className="space-y-3 text-sm">
            <summary className="cursor-pointer">
              Other Slack setup methods
            </summary>
            {!scope && (
              <Link
                className="block underline"
                {...routes.app({
                  origin: "bundled",
                  provider: "slack",
                  setup: "web-api",
                  method: "browser",
                })}
              >
                Use an existing browser session
              </Link>
            )}
            {setupId !== "hosted-mcp" && (
              <Link
                className="block underline"
                {...routes.app({
                  origin: "bundled",
                  provider: "slack",
                  setup: "hosted-mcp",
                  method: "oauth",
                })}
              >
                Use Slack hosted MCP
              </Link>
            )}
          </details>
        )}

      {simple &&
        provider.providerId === "notion" &&
        authentication !== "oauth-code" && (
          <p className="text-sm text-muted-foreground">
            Create an internal integration in Notion, copy its token, and share
            the pages you want to use with that integration.
          </p>
        )}
      {(!simple || authentication !== "oauth-code") && (
        <details>
          <summary className="cursor-pointer text-sm">Setup help</summary>
          <CatalogGuidance
            input={{
              origin: provider.origin,
              providerId: provider.providerId,
              revision: provider.revision,
              digest: provider.digest,
              setupId,
            }}
          />
        </details>
      )}
      <div hidden={simple && !!preview.data}>
        <CatalogCreateForm
          id="catalog-create"
          simple={simple}
          allowInternal={!scope}
          allowTeamCredential={shared}
          providerName={provider.name}
          authentication={authentication}
          endpoint={setup?.endpoint}
          stale={provider.stale}
          bundled={provider.origin === "bundled"}
          pending={pending}
          error={preview.error?.message ?? create.error?.message}
          onSubmit={({ secret, teamResource, ...input }) => {
            const team = teamCredentialControlInput(teamResource);
            const registration = slackWebApi
              ? (slackAppQuery.data ?? null)
              : null;
            preview.mutate(
              {
                ...input,
                ...(secret ? { secret } : {}),
                ...team,
                ...(team.teamControl
                  ? { resource: team.teamControl.resource }
                  : {}),
                origin: provider.origin,
                providerId: provider.providerId,
                revision: provider.revision,
                digest: provider.digest,
                setupId,
              },
              {
                onSuccess: () => {
                  setReviewedSlackApp(registration);
                },
              },
            );
          }}
        />
      </div>
      {preview.data && (
        <section className="space-y-2 rounded border p-3 text-sm">
          <h3 className="font-medium">Ready to connect {provider.name}</h3>
          <p>{preview.variables?.name}</p>
          {preview.data.selection.teamControl && (
            <p>
              Team-controlled resource:{" "}
              {preview.data.selection.teamControl.resource}
            </p>
          )}
          <p className="break-all text-muted-foreground">
            {preview.data.resolved.endpoint}
          </p>
          <p className="text-muted-foreground">
            {authentication === "oauth-code"
              ? directOAuth
                ? "Continue to sign in and choose your workspace. No app credentials are needed."
                : "You will sign in after adding this connection."
              : authentication === "none"
                ? "No credentials are required."
                : "Your token will be stored securely."}
          </p>
          {simple && (
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => {
                preview.reset();
                create.reset();
                setReviewedSlackApp(null);
              }}
            >
              Edit details
            </Button>
          )}
          {preview.data.resolved.credential.type === "oauth" &&
            !directOAuth && (
              <details open={simple ? undefined : true} className="space-y-2">
                <summary className="cursor-pointer">
                  App setup requirements
                </summary>
                {preview.data.resolved.credential.type === "oauth" &&
                  preview.data.guidance.prerequisites.map((item) => {
                    return <p key={item.id}>{item.text}</p>;
                  })}
                {preview.data.resolved.credential.type === "oauth" &&
                  preview.data.guidance.steps.map((item) => {
                    return <p key={item.id}>{item.text}</p>;
                  })}
              </details>
            )}
        </section>
      )}
      {simple && preview.data && create.error && (
        <p role="alert">{create.error.message}</p>
      )}
      <PageFooter>
        <Button
          variant="outline"
          onClick={() => navigate(routes.add())}
          disabled={pending}
        >
          Cancel
        </Button>
        {(!simple || !preview.data) && (
          <Button type="submit" form="catalog-create" disabled={pending}>
            {preview.isPending
              ? "Checking…"
              : simple
                ? "Continue"
                : "Review creation"}
          </Button>
        )}
        {preview.data && (
          <Button
            disabled={pending}
            onClick={() => {
              if (preview.variables && preview.data) {
                create.mutate(
                  {
                    ...preview.variables,
                    confirmation: preview.data.confirmation,
                  },
                  {
                    onSuccess: (connection) => {
                      if (simple && directOAuth) {
                        start.mutate(
                          {
                            id: connection.id,
                            revision: connection.revision,
                            ...(installationSlackApp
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
                            onError: () => {
                              void navigate(
                                routes.authentication(connection.id, {
                                  startFailed: true,
                                }),
                              );
                            },
                          },
                        );
                        return;
                      }
                      void navigate(
                        authentication === "oauth-code"
                          ? routes.authentication(connection.id)
                          : routes.details(connection.id),
                      );
                    },
                  },
                );
              }
            }}
          >
            {create.isPending || start.isPending
              ? "Connecting…"
              : simple
                ? directOAuth
                  ? `Continue to ${provider.name}`
                  : "Add connection"
                : "Confirm creation"}
          </Button>
        )}
      </PageFooter>
    </PageContent>
  );
}
