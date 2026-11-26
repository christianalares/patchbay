import {
  personalClientRevokeSchema,
  workspaceIdSchema,
} from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { and, eq, isNull } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { BackupFence } from "./backup-fence.js";
import type { CollaborativeAuthentication } from "./collaborative-auth.js";
import type { createCollaborativeAuthDatabase } from "./collaborative-auth-database.js";
import { userClientAuthorization } from "./collaborative-schema.js";
import { githubPersonalWorkspace } from "./collaborative-workspaces.js";
import type { createConsumerService } from "./consumer.js";
import {
  consumerRecords,
  pruneClientRegistrations,
} from "./consumer-records.js";
import { consumerSecrets } from "./consumer-secrets.js";

type ClientIdentity = Pick<CollaborativeAuthentication, "requireClientSession">;
type ClientConsent = Pick<
  typeof userClientAuthorization.$inferInsert,
  "id" | "userId" | "clientId" | "resource" | "label"
> & { sessionId: string };

export function createUserClientAuthorizations(
  db: BetterSQLite3Database,
  key: Buffer,
  installationId: string,
  epoch: string,
  consumer: ReturnType<typeof createConsumerService>,
  work: BackupFence,
  persistence: ReturnType<typeof createCollaborativeAuthDatabase>,
) {
  const secrets = consumerSecrets(key, installationId, epoch);
  let issuer: string | undefined;
  let resource: string | undefined;
  function assertWritable() {
    work.assertWritable();
    persistence.assertOutsideOtherTransaction();
  }
  const records = consumerRecords(
    db,
    secrets,
    () => {
      if (!issuer) {
        throw new OperationError(
          "CONSUMER_UNAVAILABLE",
          "Configure the consumer issuer first.",
        );
      }
      return `user:${issuer}:${epoch}`;
    },
    { assertWritable },
  );

  function account(userId: string) {
    return `user:${epoch}:${userId}`;
  }

  function availableAccount(accountId: string) {
    persistence.assertOutsideOtherTransaction();
    const prefix = `user:${epoch}:`;
    return (
      accountId.startsWith(prefix) &&
      !!githubPersonalWorkspace(db, accountId.slice(prefix.length))
    );
  }

  function lookup(id: string) {
    return db
      .select()
      .from(userClientAuthorization)
      .where(
        and(
          eq(userClientAuthorization.id, id),
          eq(userClientAuthorization.epoch, epoch),
        ),
      )
      .get();
  }

  function binding(id: string) {
    persistence.assertOutsideOtherTransaction();
    const saved = lookup(id);
    if (
      !saved ||
      saved.resource !== resource ||
      saved.revokedAt !== null ||
      saved.expiresAt <= Date.now()
    ) {
      return undefined;
    }
    const workspace = githubPersonalWorkspace(db, saved.userId);
    return workspace ? { ...saved, workspaceId: workspace.id } : undefined;
  }

  function references() {
    return db
      .select()
      .from(userClientAuthorization)
      .where(eq(userClientAuthorization.epoch, epoch))
      .all();
  }

  function revoke(id: string) {
    assertWritable();
    db.transaction(() => {
      db.update(userClientAuthorization)
        .set({ revokedAt: Date.now() })
        .where(
          and(
            eq(userClientAuthorization.id, id),
            eq(userClientAuthorization.epoch, epoch),
            isNull(userClientAuthorization.revokedAt),
          ),
        )
        .run();
      records.revoke(id);
      records.remove("Grant", id);
    });
  }

  return {
    coordinator: consumer.coordinator,
    reserve: consumer.reserve,
    records,
    binding,
    revoke,
    account,
    availableAccount,
    cookieKey: secrets.cookieKey,
    configure(value: string) {
      if (issuer && issuer !== value) {
        throw new OperationError(
          "CONSUMER_UNAVAILABLE",
          "The installation has one canonical consumer issuer.",
        );
      }
      issuer = value;
      resource = `${new URL(value).origin}/mcp`;
    },
    activeClientIds() {
      return new Set(
        references()
          .filter((saved) => binding(saved.id))
          .map((saved) => saved.clientId),
      );
    },
    pruneRegistrations() {
      assertWritable();
      pruneClientRegistrations(records, references(), (id) => !!binding(id));
    },
    createAuthorization({ sessionId, ...consent }: ClientConsent) {
      assertWritable();
      persistence.assertActiveSession(consent.userId, sessionId);
      if (
        consent.resource !== resource ||
        !githubPersonalWorkspace(db, consent.userId) ||
        !records.get("Client", consent.clientId)
      ) {
        throw new OperationError(
          "INVALID_ENROLLMENT",
          "Start client authorization again.",
        );
      }
      const createdAt = Date.now();
      db.insert(userClientAuthorization)
        .values({
          ...consent,
          epoch,
          createdAt,
          expiresAt: createdAt + 365 * 86400_000,
        })
        .run();
    },
    async authorizations(
      identity: ClientIdentity,
      headers: Headers,
      input: unknown,
    ) {
      const { userId, personalId, sessionId } =
        await identity.requireClientSession(headers);
      persistence.assertActiveSession(userId, sessionId);
      const { id } = workspaceIdSchema.parse(input);
      if (id !== personalId) {
        throw new OperationError(
          "UNAUTHORIZED",
          "Your GitHub session changed. Sign in again to see your Clients.",
        );
      }
      if (!resource) {
        throw new OperationError(
          "CONSUMER_UNAVAILABLE",
          "Configure the consumer issuer first.",
        );
      }
      return {
        resource,
        items: db
          .select()
          .from(userClientAuthorization)
          .where(
            and(
              eq(userClientAuthorization.userId, userId),
              eq(userClientAuthorization.epoch, epoch),
            ),
          )
          .orderBy(userClientAuthorization.createdAt)
          .all()
          .map((saved) => ({
            id: saved.id,
            label: saved.label,
            status: binding(saved.id)
              ? ("active" as const)
              : ("inactive" as const),
            createdAt: new Date(saved.createdAt).toISOString(),
          })),
      };
    },
    revokeAuthorization(
      identity: ClientIdentity,
      headers: Headers,
      input: unknown,
    ) {
      return consumer.coordinator.run(async () => {
        const { userId, sessionId } =
          await identity.requireClientSession(headers);
        persistence.assertActiveSession(userId, sessionId);
        const { authorizationId } = personalClientRevokeSchema.parse(input);
        if (lookup(authorizationId)?.userId !== userId) {
          throw new OperationError(
            "CLIENT_AUTHORIZATION_UNAVAILABLE",
            "This Client Authorization is unavailable.",
          );
        }
        revoke(authorizationId);
        return { revoked: true };
      });
    },
  };
}
