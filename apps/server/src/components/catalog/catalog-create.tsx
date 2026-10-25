import { useMutation } from "@tanstack/react-query";
import { mutationOptions } from "../../mutations";
import { modals } from "../../overlays";
import type { QueryOutput } from "../../queries";
import { CatalogCreateForm } from "../forms/catalog-create-form";
import { Button } from "../ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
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
  const preview = useMutation(mutationOptions.catalog.createPreview());
  const create = useMutation(mutationOptions.catalog.create());
  const start = useMutation(mutationOptions.upstreamOAuth.start());
  const authentication = provider.setups.find(
    (setup) => setup.id === setupId,
  )?.authentication;
  const automaticOAuth =
    preview.data?.resolved.oauth?.registration === "dynamic" &&
    preview.data.resolved.oauth.clientAuthMethod === "none" &&
    !!preview.data.resolved.oauth.resourceMetadataEndpoint;
  const pending = preview.isPending || create.isPending || start.isPending;
  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>
          {simple ? "Connect" : "Create from"} {provider.name}
        </DialogTitle>
        <DialogDescription>
          {simple
            ? authentication === "oauth-code"
              ? "Continue to sign in to your account and approve access."
              : authentication === "none"
                ? "Add this app without a token or sign-in."
                : "Paste your integration token. Only resources shared with the integration will be available."
            : "Review the destination and account access before creating this connection."}
        </DialogDescription>
      </DialogHeader>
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
          providerName={provider.name}
          authentication={authentication}
          stale={provider.stale}
          bundled={provider.origin === "bundled"}
          pending={pending}
          error={preview.error?.message ?? create.error?.message}
          onSubmit={({ secret, ...input }) => {
            preview.mutate({
              ...input,
              ...(secret ? { secret } : {}),
              origin: provider.origin,
              providerId: provider.providerId,
              revision: provider.revision,
              digest: provider.digest,
              setupId,
            });
          }}
        />
      </div>
      {preview.data && (
        <section className="space-y-2 rounded border p-3 text-sm">
          <h3 className="font-medium">Ready to connect {provider.name}</h3>
          <p>{preview.variables?.name}</p>
          <p className="break-all text-muted-foreground">
            {preview.data.resolved.endpoint}
          </p>
          <p className="text-muted-foreground">
            {authentication === "oauth-code"
              ? automaticOAuth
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
              }}
            >
              Edit details
            </Button>
          )}
          {preview.data.resolved.credential.type === "oauth" &&
            !automaticOAuth && (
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
      <DialogFooter>
        <Button
          variant="outline"
          onClick={() => modals.popModal()}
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
                      if (simple && automaticOAuth) {
                        start.mutate(
                          { id: connection.id, revision: connection.revision },
                          {
                            onSuccess: (attempt) => {
                              window.location.assign(attempt.authorizationUrl);
                            },
                            onError: (error) => {
                              modals.replaceWithModal("upstreamOAuth", {
                                id: connection.id,
                                authorizationError: error.message,
                              });
                            },
                          },
                        );
                        return;
                      }
                      if (simple) {
                        modals.replaceWithModal(
                          authentication === "oauth-code"
                            ? "upstreamOAuth"
                            : "connectionInspector",
                          { id: connection.id },
                        );
                      } else {
                        modals.popModal();
                      }
                    },
                  },
                );
              }
            }}
          >
            {create.isPending || start.isPending
              ? "Connecting…"
              : simple
                ? automaticOAuth
                  ? `Continue to ${provider.name}`
                  : "Add connection"
                : "Confirm creation"}
          </Button>
        )}
      </DialogFooter>
    </DialogContent>
  );
}
