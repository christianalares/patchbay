import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { CatalogCreate } from "../../../../../components/catalog/catalog-create";
import { SlackBrowserSetup } from "../../../../../components/connections/slack-browser-setup";
import { type QueryOutput, queryOptions } from "../../../../../queries";
export const Route = createFileRoute("/_protected/connections/new/app/")({
  validateSearch: z.object({
    origin: z.string().max(128),
    provider: z.string().max(128),
    setup: z.string().max(128),
    method: z.enum(["oauth", "browser"]).optional(),
  }),
  component: Screen,
});
function Screen() {
  const search = Route.useSearch();
  const catalog = useQuery(queryOptions.catalog.browse());
  if (
    search.origin === "bundled" &&
    search.provider === "slack" &&
    search.method === "browser"
  ) {
    return (
      <main>
        <SlackBrowserSetup />
      </main>
    );
  }
  const provider = catalog.data?.providers.find((item) => {
    return item.origin === search.origin && item.providerId === search.provider;
  });
  return (
    <main className="space-y-6">
      <Link
        to="/connections/new"
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Choose an app
      </Link>
      {catalog.error && <p role="alert">{catalog.error.message}</p>}
      {catalog.isPending ? (
        <p role="status">Loading app…</p>
      ) : provider ? (
        <Creation
          key={`${search.origin}:${search.provider}:${search.setup}`}
          provider={provider}
          setupId={search.setup}
        />
      ) : (
        <p role="alert">This app is unavailable. Choose another app.</p>
      )}
    </main>
  );
}
function Creation({
  provider: initial,
  setupId,
}: {
  provider: QueryOutput["catalog"]["browse"]["providers"][number];
  setupId: string;
}) {
  const [provider] = useState(initial);
  return <CatalogCreate provider={provider} setupId={setupId} simple />;
}
