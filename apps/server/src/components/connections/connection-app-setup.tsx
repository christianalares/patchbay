import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { z } from "zod";
import { type QueryOutput, queryOptions } from "../../queries";
import { CatalogCreate } from "../catalog/catalog-create";
import {
  type connectionAppSearch,
  useConnectionRoutes,
  useConnectionWorkspace,
} from "./connection-workspace";
import { SlackBrowserSetup } from "./slack-browser-setup";

export function ConnectionAppSetup({
  search,
}: {
  search: z.infer<typeof connectionAppSearch>;
}) {
  const scope = useConnectionWorkspace();
  const routes = useConnectionRoutes();
  const catalog = useQuery(queryOptions.catalog.providerOptions(scope));
  if (
    !scope &&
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
        {...routes.add()}
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Choose an app
      </Link>
      {catalog.error ? (
        <p role="alert">{catalog.error.message}</p>
      ) : catalog.isPending ? (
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
  provider: QueryOutput["catalog"]["providerOptions"]["providers"][number];
  setupId: string;
}) {
  const [provider] = useState(initial);
  return <CatalogCreate provider={provider} setupId={setupId} simple />;
}
