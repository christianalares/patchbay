import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { OperationError } from "@patchbay/utils";
import { and, eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { z } from "zod";
import { renderConnectionShortcut } from "./connection-shortcut-template.js";
import type {
  shortcutGetInput,
  shortcutListInput,
} from "./connection-shortcut-tools.js";
import { accessGroupGrant, connection } from "./schema.js";

type CatalogAuthority = {
  authorizationId: string;
  resource: string;
};

type ShortcutConnection = {
  connectionId: string;
  connectionName: string;
  name: string;
};

type CatalogScope =
  | { groupId: string; groupName: string }
  | {
      scope: "human-client";
      list: () => ShortcutConnection[];
      get: (id: string) => ShortcutConnection | undefined;
    };

export function createConnectionShortcuts(
  db: BetterSQLite3Database,
  key: Buffer,
  installationId: string,
) {
  const cursorKey = createHmac("sha256", key)
    .update(`patchbay-skill-catalog-v1:${installationId}`)
    .digest();
  const scopeKey = createHmac("sha256", key)
    .update(`patchbay-human-skill-scope-v1:${installationId}`)
    .digest();

  function grantedConnections(groupId: string, connectionId?: string) {
    return db
      .select({
        connectionId: connection.id,
        connectionName: connection.name,
        name: connection.shortcutName,
      })
      .from(accessGroupGrant)
      .innerJoin(connection, eq(connection.id, accessGroupGrant.connectionId))
      .where(
        and(
          eq(accessGroupGrant.groupId, groupId),
          connectionId === undefined
            ? undefined
            : eq(connection.id, connectionId),
        ),
      );
  }

  function render(saved: ShortcutConnection, scope: CatalogScope) {
    const content = renderConnectionShortcut(
      saved.name,
      installationId,
      saved.connectionId,
      "scope" in scope,
    );
    const revision = `sha256:${createHash("sha256").update(content, "utf8").digest("hex")}`;
    return {
      entry: { kind: "connection-shortcut" as const, ...saved, revision },
      content,
    };
  }

  return {
    list(
      authority: CatalogAuthority,
      scope: CatalogScope,
      args: z.output<typeof shortcutListInput>,
    ) {
      const identity = {
        version: 1 as const,
        installationId,
        ...("scope" in scope
          ? {
              scope: scope.scope,
              scopeId: createHmac("sha256", scopeKey)
                .update(authority.authorizationId)
                .digest("base64url"),
            }
          : { groupId: scope.groupId, groupName: scope.groupName }),
      };
      const saved =
        "scope" in scope
          ? scope
              .list()
              .sort((a, b) => a.connectionId.localeCompare(b.connectionId))
          : grantedConnections(scope.groupId).orderBy(connection.id).all();
      const entries = saved.map(
        (connection) => render(connection, scope).entry,
      );
      const snapshot = createHash("sha256")
        .update(
          JSON.stringify([
            identity,
            authority.authorizationId,
            authority.resource,
            args.limit,
            entries,
          ]),
        )
        .digest();
      const sign = (payload: string) => {
        return createHmac("sha256", cursorKey)
          .update(snapshot)
          .update(payload)
          .digest("base64url");
      };
      const offset =
        args.cursor === undefined
          ? 0
          : continuationOffset(args.cursor, entries.length, sign);
      const next = offset + args.limit;
      const page = { ...identity, entries: entries.slice(offset, next) };
      return next < entries.length
        ? {
            ...page,
            complete: false as const,
            nextCursor: `${next}.${sign(String(next))}`,
          }
        : { ...page, complete: true as const };
    },
    get(scope: CatalogScope, args: z.output<typeof shortcutGetInput>) {
      const saved =
        "scope" in scope
          ? scope.get(args.connectionId)
          : grantedConnections(scope.groupId, args.connectionId).get();
      if (!saved) {
        return undefined;
      }
      const { entry, content } = render(saved, scope);
      if (entry.revision !== args.revision) {
        throw new OperationError(
          "SKILL_REVISION_CHANGED",
          "This skill revision changed. List the catalog again before fetching it.",
        );
      }
      return {
        ...entry,
        version: 1 as const,
        installationId,
        files: [{ path: "SKILL.md", encoding: "utf-8", content }] as const,
      };
    },
  };
}

function continuationOffset(
  continuation: string,
  itemCount: number,
  sign: (payload: string) => string,
) {
  const [value, payload, signature] =
    /^([1-9][0-9]*)\.([A-Za-z0-9_-]{43})$/.exec(continuation) ?? [];
  const offset = Number(payload);
  if (
    value !== continuation ||
    !payload ||
    !signature ||
    !Number.isSafeInteger(offset) ||
    offset >= itemCount ||
    !timingSafeEqual(Buffer.from(signature), Buffer.from(sign(payload)))
  ) {
    throw new OperationError(
      "SKILL_CATALOG_CHANGED",
      "The skill catalog changed or its cursor is invalid. Restart from the first page.",
    );
  }
  return offset;
}
