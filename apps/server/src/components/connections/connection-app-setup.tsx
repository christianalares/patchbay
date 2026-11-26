import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useRef } from "react";
import type { z } from "zod";
import { workspaceAccessDenied } from "../../lib/connection-workspace";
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
  return (
    <AppCreation
      key={`${search.origin}:${search.provider}:${search.setup}`}
      search={search}
    />
  );
}

function AppCreation({
  search,
}: {
  search: z.infer<typeof connectionAppSearch>;
}) {
  const scope = useConnectionWorkspace();
  const routes = useConnectionRoutes();
  const catalog = useQuery(queryOptions.catalog.providerOptions(scope));
  const draftProvider = useRef<
    QueryOutput["catalog"]["providerOptions"]["providers"][number] | undefined
  >(undefined);
  if (scope && workspaceAccessDenied(catalog.error)) {
    draftProvider.current = undefined;
  } else if (!draftProvider.current) {
    draftProvider.current = catalog.data?.providers.find((item) => {
      return (
        item.origin === search.origin && item.providerId === search.provider
      );
    });
  }

  const provider = draftProvider.current;
  return (
    <main className="space-y-6">
      <Link
        {...routes.add()}
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Choose an app
      </Link>
      {provider ? (
        <>
          {catalog.error && (
            <p role="alert">
              Refresh failed: {catalog.error.message} Your draft is retained.
            </p>
          )}
          <CatalogCreate provider={provider} setupId={search.setup} simple />
        </>
      ) : catalog.error ? (
        <p role="alert">{catalog.error.message}</p>
      ) : catalog.isPending ? (
        <p role="status">Loading app…</p>
      ) : (
        <p role="alert">This app is unavailable. Choose another app.</p>
      )}
    </main>
  );
}
