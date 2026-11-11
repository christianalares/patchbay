import { randomUUID } from "node:crypto";
import {
  accessGroupCreateSchema,
  accessGroupGrantRemoveSchema,
  accessGroupGrantSchema,
  accessGroupIdSchema,
  accessGroupRenameSchema,
  accessGroupWriteSchema,
} from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { and, eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { OwnerAuthority } from "./owner.js";
import { accessGroup, accessGroupGrant, connection } from "./schema.js";

function createAccessGroupOperations(
  db: BetterSQLite3Database,
  enrollment: Pick<
    ReturnType<typeof import("./consumer.js").createConsumerService>,
    "initialize" | "revokeGroup"
  >,
) {
  function summary(saved: typeof accessGroup.$inferSelect) {
    const grants = db
      .select({
        connectionId: accessGroupGrant.connectionId,
        mode: accessGroupGrant.mode,
      })
      .from(accessGroupGrant)
      .where(eq(accessGroupGrant.groupId, saved.id))
      .orderBy(accessGroupGrant.connectionId)
      .all();
    return { ...saved, grants };
  }

  function selected(id: string, revision?: number) {
    const parsed = accessGroupIdSchema.safeParse({ id });
    const saved = parsed.success
      ? db
          .select()
          .from(accessGroup)
          .where(eq(accessGroup.id, parsed.data.id))
          .get()
      : undefined;
    if (!saved) {
      throw new OperationError(
        "ACCESS_GROUP_UNAVAILABLE",
        "This Access Group is unavailable. Refresh the Access Groups list.",
      );
    }
    if (revision !== undefined && saved.revision !== revision) {
      throw new OperationError(
        "ACCESS_GROUP_CHANGED",
        "This Access Group changed. Refresh its policy and try again.",
      );
    }
    return saved;
  }

  function changeGrant(
    authority: OwnerAuthority,
    input: unknown,
    remove: boolean,
  ) {
    authority.assert();
    const parsed = (
      remove ? accessGroupGrantRemoveSchema : accessGroupGrantSchema
    ).safeParse(input);
    if (!parsed.success) {
      throw new OperationError(
        "INPUT_INVALID",
        "Supply the current Access Group revision and Connection ID; choose all, selected, or read-only mode.",
      );
    }
    const { id, revision, connectionId } = parsed.data;
    return db.transaction((tx) => {
      authority.assert();
      const saved = selected(id, revision);
      if (
        !tx
          .select({ id: connection.id })
          .from(connection)
          .where(eq(connection.id, connectionId))
          .get()
      ) {
        throw new OperationError(
          "CONNECTION_UNAVAILABLE",
          "This Connection is unavailable. Refresh the shared Connections list and try again.",
        );
      }
      if (remove) {
        tx.delete(accessGroupGrant)
          .where(
            and(
              eq(accessGroupGrant.groupId, id),
              eq(accessGroupGrant.connectionId, connectionId),
            ),
          )
          .run();
      } else {
        tx.insert(accessGroupGrant)
          .values({
            groupId: id,
            connectionId,
            mode: accessGroupGrantSchema.parse(input).mode,
          })
          .onConflictDoUpdate({
            target: [accessGroupGrant.groupId, accessGroupGrant.connectionId],
            set: { mode: accessGroupGrantSchema.parse(input).mode },
          })
          .run();
      }
      const updated = { ...saved, revision: saved.revision + 1 };
      tx.update(accessGroup)
        .set({ revision: updated.revision })
        .where(eq(accessGroup.id, id))
        .run();
      return summary(updated);
    });
  }

  return {
    create(authority: OwnerAuthority, input: unknown) {
      authority.assert();
      const parsed = accessGroupCreateSchema.safeParse(input);
      if (!parsed.success) {
        throw new OperationError(
          "INPUT_INVALID",
          "Enter an Access Group name of 1–100 characters.",
        );
      }
      const saved = {
        id: randomUUID(),
        name: parsed.data.name,
        generation: 1,
        revision: 1,
      };
      authority.assert();
      db.transaction(() => {
        db.insert(accessGroup).values(saved).run();
        enrollment.initialize(saved);
      });
      return summary(saved);
    },
    list(authority: OwnerAuthority) {
      authority.assert();
      return db
        .select()
        .from(accessGroup)
        .orderBy(accessGroup.id)
        .all()
        .map(summary);
    },
    inspect(authority: OwnerAuthority, id: string) {
      authority.assert();
      return summary(selected(id));
    },
    grant(authority: OwnerAuthority, input: unknown) {
      return changeGrant(authority, input, false);
    },
    removeGrant(authority: OwnerAuthority, input: unknown) {
      return changeGrant(authority, input, true);
    },
    rename(authority: OwnerAuthority, input: unknown) {
      authority.assert();
      const parsed = accessGroupRenameSchema.safeParse(input);
      if (!parsed.success) {
        throw new OperationError(
          "INPUT_INVALID",
          "Enter an Access Group name of 1–100 characters and its current revision.",
        );
      }
      const { id, revision, name } = parsed.data;
      return db.transaction((tx) => {
        authority.assert();
        const saved = selected(id, revision);
        const updated = { ...saved, name, revision: saved.revision + 1 };
        tx.update(accessGroup)
          .set({ name, revision: updated.revision })
          .where(eq(accessGroup.id, id))
          .run();
        return summary(updated);
      });
    },
    remove(authority: OwnerAuthority, input: unknown) {
      authority.assert();
      const parsed = accessGroupWriteSchema.safeParse(input);
      if (!parsed.success) {
        throw new OperationError(
          "INPUT_INVALID",
          "Supply the current Access Group ID and revision.",
        );
      }
      const { id, revision } = parsed.data;
      return db.transaction((tx) => {
        authority.assert();
        selected(id, revision);
        enrollment.revokeGroup(id);
        tx.delete(accessGroup).where(eq(accessGroup.id, id)).run();
        return { removed: true as const, accessGroupId: id };
      });
    },
  };
}

export function createAccessGroupService(
  db: BetterSQLite3Database,
  enrollment: Pick<
    ReturnType<typeof import("./consumer.js").createConsumerService>,
    "initialize" | "revokeGroup"
  >,
  coordinator: ReturnType<
    typeof import("./consumer-coordinator.js").createConsumerCoordinator
  >,
) {
  const operations = createAccessGroupOperations(db, enrollment);
  return {
    ...operations,
    create(authority: OwnerAuthority, input: unknown) {
      return coordinator.run(() => operations.create(authority, input));
    },
    rename(authority: OwnerAuthority, input: unknown) {
      return coordinator.run(() => operations.rename(authority, input));
    },
    remove(authority: OwnerAuthority, input: unknown) {
      return coordinator.run(() => operations.remove(authority, input));
    },
    grant(authority: OwnerAuthority, input: unknown) {
      return coordinator.run(() => operations.grant(authority, input));
    },
    removeGrant(authority: OwnerAuthority, input: unknown) {
      return coordinator.run(() => operations.removeGrant(authority, input));
    },
  };
}
