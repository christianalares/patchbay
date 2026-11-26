import { tryCatch } from "@patchbay/utils";
import { z } from "zod";
import type {
  Catalog,
  CatalogEntry,
  shortcutClient,
} from "./connection-shortcut-client.js";

export const shortcutUuid = z.uuid().regex(/^[0-9a-f-]+$/);

export function shortcutResource(resource: string) {
  const path = resource.match(
    /^https?:\/\/[^/?#\\@\s]+\/mcp(?:\/([^/?#]+))?$/i,
  );
  const endpoint = new URL(resource);
  const groupId = path?.[1] ? shortcutUuid.parse(path[1]) : null;
  const canonical = `${endpoint.origin}/mcp${groupId ? `/${groupId}` : ""}`;
  if (!path || endpoint.href !== canonical) {
    throw new Error("Expected a configured Patchbay MCP resource URL");
  }
  return { url: endpoint.href, groupId };
}

export function catalogMatchesResource(
  catalog: Catalog,
  resource: ReturnType<typeof shortcutResource>,
) {
  return resource.groupId === ("groupId" in catalog ? catalog.groupId : null);
}

export function isHarnessEndpoint(endpoint: string) {
  return /^harness:[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(endpoint);
}

export async function collectCatalogs<
  Client extends { endpoint: string },
  Result,
>(
  clients: readonly Client[],
  readCatalog: (client: Client) => Promise<Result>,
  configured: Iterable<string> = [],
) {
  const byEndpoint = new Map<string, Client[]>();
  for (const endpoint of configured) {
    byEndpoint.set(endpoint, []);
  }
  for (const client of clients) {
    const aliases = byEndpoint.get(client.endpoint);
    if (aliases) {
      aliases.push(client);
    } else {
      byEndpoint.set(client.endpoint, [client]);
    }
  }

  const fresh = new Map<string, Result>();
  const unavailable: { endpoint: string; detail: string }[] = [];
  for (const [endpoint, aliases] of byEndpoint) {
    let detail = "No callable server for the configured endpoint";
    for (const client of aliases) {
      const [error, result] = await tryCatch(() => readCatalog(client));
      if (!error) {
        fresh.set(endpoint, result);
        break;
      }
      detail = error.message;
    }
    if (!fresh.has(endpoint)) {
      unavailable.push({ endpoint, detail });
    }
  }
  return { fresh, unavailable };
}

type Client = ReturnType<typeof shortcutClient>;
type Protocol = Awaited<ReturnType<Client["bootstrap"]>>;
type FreshCatalog = { catalog: Catalog; protocol: Protocol };
export type EndpointSetup = {
  clients: readonly Client[];
  inventory: {
    complete: boolean;
    urls: readonly string[];
    sources?: readonly string[];
  };
};
export type Contribution = {
  entry: CatalogEntry;
  names: Set<string>;
  sources: FreshCatalog[];
};

function humanScope(catalog: Catalog) {
  return "scopeId" in catalog
    ? `${catalog.installationId}/${catalog.scopeId}`
    : undefined;
}

export async function readShortcutInventory(
  input: Client | EndpointSetup,
  prompt: string,
) {
  const { clients, inventory } =
    "inventory" in input
      ? input
      : { clients: [input], inventory: { complete: false, urls: [] } };
  const urls = new Set(
    inventory.urls
      .map(shortcutResource)
      .filter(({ groupId }) => groupId !== null)
      .map(({ url }) => url),
  );
  const humanSources = new Set(
    inventory.sources?.map((key) => `harness:${key}`),
  );
  if ([...humanSources].some((source) => !isHarnessEndpoint(source))) {
    throw new Error("Expected stable configured human sources");
  }
  const callableHumanSources = clients.flatMap(({ humanSource }) =>
    humanSource ? [humanSource] : [],
  );
  if (new Set(callableHumanSources).size !== callableHumanSources.length) {
    throw new Error("Configured human sources must have distinct keys");
  }
  const configured = new Set([
    ...urls,
    ...humanSources,
    ...clients.map(({ endpoint }) => endpoint),
  ]);
  const aliases = new Map<string, string>();
  for (const { verifiedAlias, endpoint } of clients) {
    if (verifiedAlias) {
      aliases.set(verifiedAlias, endpoint);
    }
  }
  // An unbound configured server could account for an omitted saved URL.
  const complete =
    inventory.complete &&
    clients.every(
      ({ endpoint, humanSource }) => humanSource || urls.has(endpoint),
    );
  const completeHuman =
    inventory.complete &&
    inventory.sources !== undefined &&
    callableHumanSources.every((source) => humanSources.has(source));
  const { fresh, unavailable } = await collectCatalogs(
    clients,
    async (client) => {
      const protocol = await client.bootstrap(prompt);
      const catalog = await protocol.catalog();
      return { protocol, catalog };
    },
    [...urls, ...humanSources],
  );

  function reconcile(saved: Record<string, Catalog>) {
    const retained = new Map<string, Catalog>();
    const unverifiedRemovals: string[] = [];
    const freshScopes = new Map<string, Catalog | undefined>();
    for (const { catalog } of fresh.values()) {
      const scope = humanScope(catalog);
      if (!scope) {
        continue;
      }
      if (!freshScopes.has(scope)) {
        freshScopes.set(scope, catalog);
      } else if (
        JSON.stringify(freshScopes.get(scope)) !== JSON.stringify(catalog)
      ) {
        freshScopes.set(scope, undefined);
      }
    }
    for (const [endpoint, catalog] of Object.entries(saved)) {
      const scope = humanScope(catalog);
      if (scope) {
        if (!fresh.has(endpoint)) {
          // Publish known updates under unavailable aliases too, so a later run
          // cannot resurrect an old contribution when all aliases are offline.
          const current = freshScopes.get(scope) ?? catalog;
          if (configured.has(endpoint)) {
            retained.set(endpoint, current);
          } else if (!completeHuman) {
            retained.set(endpoint, current);
            unverifiedRemovals.push(endpoint);
          }
        }
        continue;
      }
      const mapped = aliases.get(endpoint);
      const key =
        mapped && catalogMatchesResource(catalog, shortcutResource(mapped))
          ? mapped
          : endpoint;
      if (fresh.has(key)) {
        continue;
      }
      if (configured.has(key)) {
        // Keep the saved keys distinct until the URL supplies a replacement.
        retained.set(endpoint, catalog);
      } else if (!complete || isHarnessEndpoint(key)) {
        retained.set(endpoint, catalog);
        unverifiedRemovals.push(endpoint);
      }
    }
    for (const [endpoint, { catalog }] of fresh) {
      retained.set(endpoint, catalog);
    }
    const latest = Object.fromEntries(
      [...retained].sort(([left], [right]) => left.localeCompare(right)),
    );
    return { latest, unverifiedRemovals, ...contributions(latest, fresh) };
  }

  const protocols = [...fresh.values()].map(({ protocol }) => protocol);
  return { protocols, unavailable, reconcile };
}

function contributions(
  endpoints: Record<string, Catalog>,
  fresh: ReadonlyMap<string, FreshCatalog>,
) {
  const desired = new Map<string, Contribution>();
  const catalogConflicts = new Set<string>();
  const names = new Map<string, string>();
  for (const [endpoint, catalog] of Object.entries(endpoints)) {
    const source = fresh.get(endpoint);
    for (const entry of catalog.entries) {
      const identity = `${catalog.installationId}/${entry.connectionId}`;
      const previous = desired.get(identity);
      if (!previous || (source && previous.sources.length === 0)) {
        desired.set(identity, {
          entry,
          names: new Set([entry.name]),
          sources: source ? [source] : [],
        });
      } else if (source) {
        previous.names.add(entry.name);
        if (
          previous.entry.name !== entry.name ||
          previous.entry.revision !== entry.revision
        ) {
          catalogConflicts.add(identity);
        }
        previous.sources.push(source);
      } else if (previous.sources.length === 0) {
        previous.names.add(entry.name);
      }
    }
  }
  for (const [identity, contribution] of desired) {
    for (const name of contribution.names) {
      const other = names.get(name);
      if (other !== undefined) {
        catalogConflicts.add(identity);
        catalogConflicts.add(other);
      }
      names.set(name, identity);
    }
  }
  return { desired, catalogConflicts };
}

export async function readBundle({ entry, sources }: Contribution) {
  let failure = new Error("No fresh catalog for this bundle");
  let stale: Error | undefined;
  for (const { protocol, catalog } of sources) {
    const [error, content] = await tryCatch(() => {
      return protocol.bundle(catalog, entry);
    });
    if (!error) {
      return content;
    }
    failure = error;
    if (isStaleRevision(error)) {
      stale = error;
    }
  }
  throw stale ?? failure;
}

export function isStaleRevision(error: Error) {
  return "code" in error && error.code === "SKILL_REVISION_CHANGED";
}
