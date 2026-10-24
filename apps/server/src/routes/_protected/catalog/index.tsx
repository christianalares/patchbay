import { useMutation, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useHydrated } from "@tanstack/react-router";
import { Button } from "../../../components/ui/button";
import { mutationOptions } from "../../../mutations";
import { modals } from "../../../overlays";
import { queryOptions } from "../../../queries";
export const Route = createFileRoute("/_protected/catalog/")({
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(queryOptions.catalog.browse()),
  component: CatalogPage,
  errorComponent: () => {
    return (
      <p role="alert">
        Catalog could not be loaded. Reload to inspect current status.
      </p>
    );
  },
});
function CatalogPage() {
  const hydrated = useHydrated();
  const { data } = useSuspenseQuery(queryOptions.catalog.browse());
  const refresh = useMutation(mutationOptions.catalog.refresh());
  const fork = useMutation(mutationOptions.catalog.fork());
  const withdraw = useMutation(mutationOptions.catalog.withdraw());
  return (
    <main className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Provider Catalog</h1>
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={!hydrated}
            variant="outline"
            onClick={() => modals.pushModal("catalogImport", { editing: null })}
          >
            Import local definition
          </Button>
          <Button
            disabled={!hydrated}
            variant="outline"
            onClick={() =>
              modals.pushModal("catalogSource", { source: data.source })
            }
          >
            Configure source
          </Button>
          <Button
            disabled={refresh.isPending || data.source.state !== "configured"}
            onClick={() => refresh.mutate()}
          >
            Refresh catalog
          </Button>
        </div>
      </header>
      <section className="space-y-2 rounded border p-4 text-sm">
        <p>
          Source: {data.source.state}; last result:{" "}
          {data.source.lastResult ?? "Never checked"}
        </p>
        <p>
          Verified sequence: {data.source.sequence ?? "None"}; stale:{" "}
          {data.source.stale ? "Yes" : "No"}
        </p>
        <p>Trusted for new setup: {data.source.trusted ? "Yes" : "No"}</p>
        <p>
          Last verified:{" "}
          {data.source.verifiedAt
            ? new Date(data.source.verifiedAt).toISOString()
            : "None"}
        </p>
        <p>
          Last attempt:{" "}
          {data.source.lastAttemptAt
            ? new Date(data.source.lastAttemptAt).toISOString()
            : "None"}
        </p>
        <p>
          Expiry:{" "}
          {data.source.expiresAt
            ? new Date(data.source.expiresAt).toISOString()
            : "None"}
        </p>
        <p>
          Next attempt:{" "}
          {data.source.nextAttemptAt
            ? new Date(data.source.nextAttemptAt).toISOString()
            : "None"}
        </p>
        <p>
          Refresh offers setup choices. Saved Connections keep their own applied
          snapshots and credentials.
        </p>
      </section>
      {(refresh.error ?? fork.error ?? withdraw.error) && (
        <p role="alert">
          {(refresh.error ?? fork.error ?? withdraw.error)?.message}
        </p>
      )}
      {data.providers.length === 0 && (
        <p>
          No definitions cached. Import an Owner-local definition or configure
          an explicitly trusted catalog source.
        </p>
      )}
      <div className="grid gap-4">
        {data.providers.map((provider) => {
          return (
            <article
              key={`${provider.origin}:${provider.providerId}`}
              className="min-w-0 space-y-3 rounded border p-4"
            >
              <h2 className="text-lg font-medium">{provider.name}</h2>
              <p className="whitespace-pre-wrap">{provider.summary}</p>
              <p className="break-all text-xs">
                {provider.origin} / {provider.providerId} / revision{" "}
                {provider.revision} / {provider.status}
                {provider.stale ? " / stale" : ""}
              </p>
              <p className="break-all text-xs">{provider.digest}</p>
              <p>{provider.reason}</p>
              {!provider.available && (
                <p>
                  Historical or unavailable for new setup. Existing Connections
                  retain their applied snapshots.
                </p>
              )}
              <p className="text-xs">Provenance: {provider.provenance.kind}</p>
              {provider.documentation.map((link) => {
                return (
                  <a
                    key={link.url}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mr-3 underline"
                  >
                    {link.label}
                  </a>
                );
              })}
              <div className="flex flex-wrap gap-2">
                {provider.status === "compatible" &&
                  provider.available &&
                  provider.setups.map((setup) => {
                    return (
                      <Button
                        disabled={!hydrated}
                        key={setup.id}
                        onClick={() => {
                          return modals.pushModal("catalogCreate", {
                            provider,
                            setupId: setup.id,
                          });
                        }}
                      >
                        {provider.setups.length === 1
                          ? "Create Connection"
                          : `Create Connection: ${setup.id}`}
                      </Button>
                    );
                  })}
                {provider.status === "compatible" && provider.available && (
                  <Button
                    variant="outline"
                    disabled={fork.isPending}
                    onClick={() => {
                      return fork.mutate({
                        origin: provider.origin,
                        providerId: provider.providerId,
                        revision: provider.revision,
                        digest: provider.digest,
                      });
                    }}
                  >
                    Fork locally
                  </Button>
                )}
                {provider.origin === "local" &&
                  provider.status === "compatible" && (
                    <>
                      <Button
                        disabled={!hydrated}
                        variant="outline"
                        onClick={() => {
                          return modals.pushModal("catalogImport", {
                            editing: {
                              providerId: provider.providerId,
                              revision: provider.revision,
                            },
                          });
                        }}
                      >
                        Edit complete definition
                      </Button>
                      <Button
                        variant="outline"
                        disabled={withdraw.isPending}
                        onClick={() => {
                          return withdraw.mutate({
                            providerId: provider.providerId,
                            revision: provider.revision,
                          });
                        }}
                      >
                        Withdraw local definition
                      </Button>
                    </>
                  )}
              </div>
            </article>
          );
        })}
      </div>
    </main>
  );
}
