import { tryCatch } from "@patchbay/utils";
import { z } from "zod";
import type {
  Catalog,
  CatalogEntry,
  shortcutClient,
} from "./connection-shortcut-client.js";

export const shortcutUuid = z.uuid().regex(/^[0-9a-f-]+$/);

export function groupResource(resource: string) {
  const path = resource.match(/^https?:\/\/[^/?#\\@\s]+\/mcp\/([^/?#]+)$/i);
  const endpoint = new URL(resource);
  const groupId = shortcutUuid.parse(path?.[1]);
  if (
    endpoint.username ||
    endpoint.password ||
    endpoint.pathname !== `/mcp/${groupId}` ||
    endpoint.href !== `${endpoint.origin}/mcp/${groupId}`
  ) {
    throw new Error("Expected a configured Patchbay group resource URL");
  }
  return { url: endpoint.href, groupId };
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
  inventory: { complete: boolean; urls: readonly string[] };
};
export type Contribution = {
  entry: CatalogEntry;
  names: Set<string>;
  sources: FreshCatalog[];
};

export async function readShortcutInventory(
  input: Client | EndpointSetup,
  prompt: string,
) {
  const { clients, inventory } =
    "inventory" in input
      ? input
      : { clients: [input], inventory: { complete: false, urls: [] } };
  const urls = new Set(inventory.urls.map((url) => groupResource(url).url));
  const configured = new Set([
    ...urls,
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
    inventory.complete && clients.every(({ endpoint }) => urls.has(endpoint));
  const { fresh, unavailable } = await collectCatalogs(
    clients,
    async (client) => {
      const protocol = await client.bootstrap(prompt);
      const catalog = await protocol.catalog();
      return { protocol, catalog };
    },
    urls,
  );

  function reconcile(saved: Record<string, Catalog>) {
    const retained = new Map<string, Catalog>();
    const unverifiedRemovals: string[] = [];
    for (const [endpoint, catalog] of Object.entries(saved)) {
      const mapped = aliases.get(endpoint);
      const key =
        mapped && groupResource(mapped).groupId === catalog.groupId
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
