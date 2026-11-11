import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import {
  accessGroupIdSchema,
  accessGroupResetSchema,
  clientAuthorizationRevokeSchema,
  enrollmentRevealSchema,
  oauthClientIdSchema,
} from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { and, eq, gt, isNull, lt } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { z } from "zod";
import type { BackupFence } from "./backup-fence.js";
import { createConsumerCoordinator } from "./consumer-coordinator.js";
import { consumerRecords } from "./consumer-records.js";
import { consumerSecrets } from "./consumer-secrets.js";
import type { createOwnerService, OwnerAuthority } from "./owner.js";
import { restoreGroupReady } from "./restore-repairs.js";
import {
  accessGroup,
  accessGroupGrant,
  clientAuthorization,
  connection,
  consumerAttempt,
  consumerEnrollment,
  installation,
} from "./schema.js";

export function createConsumerService(
  db: BetterSQLite3Database,
  key: Buffer,
  installationId: string,
  owner: ReturnType<typeof createOwnerService>,
  work: BackupFence,
) {
  const epoch = z
    .string()
    .min(1)
    .parse(db.select().from(installation).get()?.authorityEpoch);
  if (!epoch) {
    throw new OperationError(
      "STATE_INCOMPATIBLE",
      "Consumer authority epoch is unavailable.",
    );
  }
  const secrets = consumerSecrets(key, installationId, epoch);
  let issuer: string | undefined;
  const records = consumerRecords(
    db,
    secrets,
    () => {
      if (!issuer) {
        throw new OperationError(
          "CONSUMER_UNAVAILABLE",
          "Configure the consumer issuer before using protocol authority.",
        );
      }
      return `${issuer}:${epoch}`;
    },
    work,
  );
  const coordinator = createConsumerCoordinator(work);
  const protocols = new Map<
    string,
    {
      records: typeof records;
      origin: string;
      accessGroupId?: string;
    }
  >();
  function binding(id: string) {
    const saved = db
      .select()
      .from(clientAuthorization)
      .where(eq(clientAuthorization.id, id))
      .get();
    const group = saved && currentGroup(saved.groupId);
    return saved &&
      group &&
      saved.epoch === epoch &&
      restoreGroupReady(db, saved.groupId) &&
      group.generation === saved.generation &&
      saved.revokedAt === null &&
      saved.expiresAt > Date.now() &&
      (!issuer ||
        [...protocols.values()].some((protocol) => {
          return (
            saved.resource === `${protocol.origin}/mcp/${saved.groupId}` &&
            (!protocol.accessGroupId ||
              protocol.accessGroupId === saved.groupId)
          );
        }))
      ? saved
      : undefined;
  }
  function revoke(id: string) {
    work.assertWritable();

    db.transaction(() => {
      db.update(clientAuthorization)
        .set({ revokedAt: Date.now() })
        .where(
          and(
            eq(clientAuthorization.id, id),
            eq(clientAuthorization.epoch, epoch),
            isNull(clientAuthorization.revokedAt),
          ),
        )
        .run();
      for (const store of protocolRecords()) {
        store.revoke(id);
        store.remove("Grant", id);
      }
    });
  }
  function currentGroup(id: string) {
    return db.select().from(accessGroup).where(eq(accessGroup.id, id)).get();
  }
  function digest(groupId: string, generation: number, password: string) {
    return createHash("sha256")
      .update(
        JSON.stringify([
          "patchbay-enrollment-v1",
          installationId,
          epoch,
          groupId,
          generation,
          password,
        ]),
      )
      .digest();
  }
  function initialize(group: typeof accessGroup.$inferSelect) {
    work.assertWritable();

    const saved = db
      .select()
      .from(consumerEnrollment)
      .where(eq(consumerEnrollment.groupId, group.id))
      .get();
    if (saved) {
      if (saved.epoch !== epoch || saved.generation !== group.generation) {
        throw new OperationError(
          "CONSUMER_STORAGE_UNAVAILABLE",
          "Enrollment authority needs restore repair before use.",
        );
      }
      return;
    }
    const password = `pb_enroll_${randomBytes(32).toString("base64url")}`;
    db.insert(consumerEnrollment)
      .values({
        groupId: group.id,
        generation: group.generation,
        epoch,
        digest: digest(group.id, group.generation, password).toString("hex"),
        encryptedPassword: secrets.seal(
          "enrollment",
          `${group.id}:${group.generation}`,
          password,
        ),
      })
      .run();
  }
  db.transaction(() => {
    for (const group of db.select().from(accessGroup).all()) {
      initialize(group);
    }
  });
  function protocolRecords() {
    return protocols.size
      ? [...protocols.values()].map((protocol) => protocol.records)
      : [records];
  }
  function activeClientIds(origin?: string) {
    return new Set(
      db
        .select()
        .from(clientAuthorization)
        .all()
        .filter((saved) => {
          return (
            binding(saved.id) &&
            (!origin || saved.resource === `${origin}/mcp/${saved.groupId}`)
          );
        })
        .map((saved) => saved.clientId),
    );
  }
  function pruneRegistrations(store = records) {
    work.assertWritable();

    const active = new Set<string>();
    const ended = new Map<string, number>();
    const references = db
      .select()
      .from(clientAuthorization)
      .where(eq(clientAuthorization.epoch, epoch))
      .all();
    for (const reference of references) {
      if (binding(reference.id)) {
        active.add(reference.clientId);
      } else {
        const endedAt = Math.min(
          reference.expiresAt,
          reference.revokedAt ?? reference.expiresAt,
        );
        ended.set(
          reference.clientId,
          Math.max(ended.get(reference.clientId) ?? 0, endedAt),
        );
      }
    }
    for (const client of store.list("Client")) {
      if (
        typeof client.client_id !== "string" ||
        typeof client.patchbayCreatedAt !== "number"
      ) {
        throw new OperationError(
          "CONSUMER_STORAGE_UNAVAILABLE",
          "Consumer registration state is incomplete. Restore matching installation state.",
        );
      }
      const unreferencedAt = Math.max(
        client.patchbayCreatedAt,
        ended.get(client.client_id) ?? 0,
      );
      if (
        !active.has(client.client_id) &&
        unreferencedAt + 30 * 86400_000 <= Date.now()
      ) {
        store.remove("Client", client.client_id);
      }
    }
  }
  function revokeGroup(groupId: string) {
    const references = db
      .select()
      .from(clientAuthorization)
      .where(
        and(
          eq(clientAuthorization.groupId, groupId),
          eq(clientAuthorization.epoch, epoch),
          isNull(clientAuthorization.revokedAt),
          gt(clientAuthorization.expiresAt, Date.now()),
        ),
      )
      .all();
    for (const reference of references) {
      revoke(reference.id);
    }
  }

  const service = {
    initialize,
    revokeGroup,
    records,
    coordinator,
    binding,
    revoke,
    currentGroup,
    cookieKey: secrets.cookieKey,
    configure(value: string) {
      if (issuer && issuer !== value) {
        throw new OperationError(
          "CONSUMER_UNAVAILABLE",
          "The primary consumer ingress has one canonical issuer.",
        );
      }
      issuer = value;
      protocols.set(value, { records, origin: new URL(value).origin });
    },
    activeClientIds,
    pruneRegistrations,
    registrations(authority: OwnerAuthority) {
      authority.assert();
      const clients = protocolRecords().flatMap((store) => {
        pruneRegistrations(store);
        return store.list("Client");
      });
      return clients.map((client) => ({
        clientId: z.string().parse(client.client_id),
        label:
          typeof client.client_name === "string"
            ? client.client_name
            : "Unnamed client",
        redirectUris: z.array(z.string()).parse(client.redirect_uris),
        authentication: z.string().parse(client.token_endpoint_auth_method),
        grantTypes: z.array(z.string()).parse(client.grant_types),
      }));
    },
    removeRegistration(authority: OwnerAuthority, input: unknown) {
      return coordinator.run(() => {
        authority.assert();
        const parsed = oauthClientIdSchema.safeParse(input);
        if (!parsed.success) {
          throw new OperationError(
            "INPUT_INVALID",
            "Choose a client ID from the registered client list.",
          );
        }
        const { id } = parsed.data;
        if (
          db
            .select()
            .from(clientAuthorization)
            .all()
            .some((saved) => saved.clientId === id && binding(saved.id))
        ) {
          throw new OperationError(
            "OAUTH_CLIENT_IN_USE",
            "This registration has active Client Authorizations. Revoke those authorizations before removing the registration.",
          );
        }
        for (const store of protocolRecords()) {
          store.remove("Client", id);
        }
        return { removed: true, clientId: id };
      });
    },
    account(groupId: string, generation: number) {
      return `group:${groupId}:${generation}:${epoch}`;
    },
    groupForAccount(id: string) {
      const matched = /^group:([a-f0-9-]+):(\d+):([a-f0-9]+)$/.exec(id);
      const group = matched?.[1] && currentGroup(matched[1]);
      return group &&
        restoreGroupReady(db, group.id) &&
        String(group.generation) === matched?.[2] &&
        matched?.[3] === epoch
        ? group
        : undefined;
    },
    createAuthorization(
      id: string,
      groupId: string,
      generation: number,
      clientId: string,
      resource: string,
      label: string,
    ) {
      work.assertWritable();

      const group = currentGroup(groupId);
      if (
        !group ||
        !restoreGroupReady(db, groupId) ||
        group.generation !== generation
      ) {
        throw new OperationError(
          "INVALID_ENROLLMENT",
          "Enrollment is no longer available. Start authorization again.",
        );
      }
      db.insert(clientAuthorization)
        .values({
          id,
          groupId,
          generation,
          epoch,
          clientId,
          resource,
          label,
          createdAt: Date.now(),
          expiresAt: Date.now() + 365 * 86400_000,
        })
        .run();
      return binding(id);
    },
    authorizations(authority: OwnerAuthority, input: unknown) {
      authority.assert();
      const parsed = accessGroupIdSchema.safeParse(input);
      if (!parsed.success) {
        throw new OperationError(
          "INPUT_INVALID",
          "Choose an Access Group ID from the Access Groups list.",
        );
      }
      const groupId = parsed.data.id;
      if (!currentGroup(groupId)) {
        throw new OperationError(
          "ACCESS_GROUP_UNAVAILABLE",
          "This Access Group is unavailable. Refresh the Access Groups list.",
        );
      }
      return db
        .select()
        .from(clientAuthorization)
        .where(eq(clientAuthorization.groupId, groupId))
        .all()
        .map((saved) => ({
          id: saved.id,
          clientId: saved.clientId,
          label: saved.label,
          resource: saved.resource,
          createdAt: new Date(saved.createdAt).toISOString(),
          expiresAt: new Date(saved.expiresAt).toISOString(),
          status: binding(saved.id) ? "active" : "inactive",
        }));
    },
    revokeAuthorization(authority: OwnerAuthority, input: unknown) {
      return coordinator.run(() => {
        authority.assert();
        const parsed = clientAuthorizationRevokeSchema.safeParse(input);
        if (!parsed.success) {
          throw new OperationError(
            "INPUT_INVALID",
            "Choose an Access Group and Client Authorization ID from its authorization list.",
          );
        }
        const { id, authorizationId } = parsed.data;
        const saved = db
          .select()
          .from(clientAuthorization)
          .where(
            and(
              eq(clientAuthorization.id, authorizationId),
              eq(clientAuthorization.groupId, id),
              eq(clientAuthorization.epoch, epoch),
            ),
          )
          .get();
        if (!currentGroup(id) || !saved) {
          throw new OperationError(
            "CLIENT_AUTHORIZATION_UNAVAILABLE",
            "This Client Authorization is unavailable in that Access Group. Refresh its authorization list.",
          );
        }
        revoke(authorizationId);
        return { revoked: true, accessGroupId: id, authorizationId };
      });
    },
    preview(groupId: string) {
      return db
        .select({
          id: connection.id,
          name: connection.name,
          mode: accessGroupGrant.mode,
        })
        .from(accessGroupGrant)
        .innerJoin(connection, eq(connection.id, accessGroupGrant.connectionId))
        .where(eq(accessGroupGrant.groupId, groupId))
        .all();
    },
    reserve(
      purpose: "enroll" | "register" | "authorize" | "token" | "revoke",
      peer: string,
      groupId?: string,
    ) {
      work.assertWritable();

      const window =
        purpose === "enroll"
          ? 300_000
          : purpose === "register"
            ? 3600_000
            : 60_000;
      const limit =
        purpose === "enroll"
          ? [100, 30]
          : purpose === "register"
            ? [200, 20]
            : [600, 120];
      db.transaction(() => {
        db.delete(consumerAttempt)
          .where(lt(consumerAttempt.attemptedAt, Date.now() - 3600_000))
          .run();
        const attempts = db
          .select()
          .from(consumerAttempt)
          .where(
            and(
              eq(consumerAttempt.purpose, purpose),
              gt(consumerAttempt.attemptedAt, Date.now() - window),
            ),
          )
          .all();
        if (
          attempts.length >= (limit[0] ?? 0) ||
          attempts.filter((entry) => entry.peer === peer).length >=
            (limit[1] ?? 0) ||
          (purpose === "enroll" &&
            attempts.filter((entry) => entry.groupId === groupId).length >= 10)
        ) {
          throw new OperationError(
            "CONSUMER_RATE_LIMITED",
            `Too many ${purpose} attempts. Retry after ${Math.ceil(window / 1000)} seconds.`,
          );
        }
        db.insert(consumerAttempt)
          .values({
            id: randomUUID(),
            purpose,
            peer,
            groupId: groupId ?? null,
            attemptedAt: Date.now(),
          })
          .run();
      });
    },
    async resetAccess(authority: OwnerAuthority, input: unknown, peer: string) {
      return work.run(async () => {
        authority.assert();
        const parsed = accessGroupResetSchema.safeParse(input);
        if (!parsed.success) {
          throw new OperationError(
            "INPUT_INVALID",
            "Supply the Access Group ID, current revision and generation, and current Owner password to reset access.",
          );
        }
        const { id, revision, generation, currentPassword } = parsed.data;
        const proof = await owner.verifyCurrentPassword(
          currentPassword,
          peer,
          authority,
        );
        return coordinator.run(() => {
          return db.transaction(() => {
            proof.assert();
            const group = currentGroup(id);
            if (!group) {
              throw new OperationError(
                "ACCESS_GROUP_UNAVAILABLE",
                "This Access Group is unavailable. Refresh the Access Groups list.",
              );
            }
            if (
              group.revision !== revision ||
              group.generation !== generation
            ) {
              throw new OperationError(
                "ACCESS_GROUP_CHANGED",
                "This Access Group changed. Inspect it before resetting access again. If an earlier reset was unconfirmed, reveal the current Enrollment Password instead.",
              );
            }
            initialize(group);
            const next = generation + 1;
            const enrollmentPassword = `pb_enroll_${randomBytes(32).toString("base64url")}`;
            db.update(consumerEnrollment)
              .set({
                generation: next,
                digest: digest(id, next, enrollmentPassword).toString("hex"),
                encryptedPassword: secrets.seal(
                  "enrollment",
                  `${id}:${next}`,
                  enrollmentPassword,
                ),
              })
              .where(eq(consumerEnrollment.groupId, id))
              .run();
            db.update(accessGroup)
              .set({ generation: next, revision: revision + 1 })
              .where(eq(accessGroup.id, id))
              .run();
            revokeGroup(id);
            return {
              reset: true,
              accessGroupId: id,
              generation: next,
              revision: revision + 1,
              enrollmentPassword,
            };
          });
        });
      });
    },
    async reveal(authority: OwnerAuthority, input: unknown, peer: string) {
      return work.run(async () => {
        authority.assert();
        const parsed = enrollmentRevealSchema.safeParse(input);
        if (!parsed.success) {
          throw new OperationError(
            "INPUT_INVALID",
            "Supply the Access Group ID and current Owner password to reveal its Enrollment Password.",
          );
        }
        const proof = await owner.verifyCurrentPassword(
          parsed.data.currentPassword,
          peer,
          authority,
        );
        proof.assert();
        const group = currentGroup(parsed.data.id);
        const saved =
          group &&
          db
            .select()
            .from(consumerEnrollment)
            .where(
              and(
                eq(consumerEnrollment.groupId, group.id),
                eq(consumerEnrollment.generation, group.generation),
                eq(consumerEnrollment.epoch, epoch),
              ),
            )
            .get();
        if (!group || !saved) {
          throw new OperationError(
            "ACCESS_GROUP_UNAVAILABLE",
            "This Access Group is unavailable. Refresh the Access Groups list.",
          );
        }
        return {
          enrollmentPassword: z
            .string()
            .parse(
              secrets.open(
                "enrollment",
                `${group.id}:${group.generation}`,
                saved.encryptedPassword,
              ),
            ),
        };
      });
    },
    verifyPassword(id: string, password: string) {
      const group = currentGroup(id);
      const saved =
        group &&
        db
          .select()
          .from(consumerEnrollment)
          .where(eq(consumerEnrollment.groupId, id))
          .get();
      const supplied = digest(id, group?.generation ?? 0, password);
      const expected = saved
        ? Buffer.from(saved.digest, "hex")
        : Buffer.alloc(32);
      const matches =
        expected.length === supplied.length &&
        timingSafeEqual(expected, supplied);
      return matches &&
        restoreGroupReady(db, id) &&
        saved?.epoch === epoch &&
        saved.generation === group?.generation
        ? group
        : undefined;
    },
  };
  return {
    ...service,
    protocol(value: string, accessGroupId: string) {
      if (!issuer || protocols.has(value) || !currentGroup(accessGroupId)) {
        throw new OperationError(
          "CONFIG_INVALID",
          "Configure the primary issuer and an existing Access Group before the distinct public ingress.",
        );
      }
      const origin = new URL(value).origin;
      const scopedRecords = consumerRecords(
        db,
        secrets,
        () => `${value}:${epoch}`,
        work,
      );
      protocols.set(value, {
        records: scopedRecords,
        origin,
        accessGroupId,
      });
      return {
        ...service,
        records: scopedRecords,
        configure(expected: string) {
          if (expected !== value) {
            throw new OperationError(
              "CONFIG_INVALID",
              "The public consumer issuer must match its explicit configuration.",
            );
          }
        },
        currentGroup(id: string) {
          return id === accessGroupId ? currentGroup(id) : undefined;
        },
        binding(id: string) {
          const saved = binding(id);
          return saved?.groupId === accessGroupId &&
            saved.resource === `${origin}/mcp/${accessGroupId}`
            ? saved
            : undefined;
        },
        groupForAccount(id: string) {
          const group = service.groupForAccount(id);
          return group?.id === accessGroupId ? group : undefined;
        },
        verifyPassword(id: string, password: string) {
          return id === accessGroupId
            ? service.verifyPassword(id, password)
            : undefined;
        },
        activeClientIds() {
          return activeClientIds(origin);
        },
        pruneRegistrations() {
          return pruneRegistrations(scopedRecords);
        },
        createAuthorization(
          id: string,
          groupId: string,
          generation: number,
          clientId: string,
          resource: string,
          label: string,
        ) {
          if (
            groupId !== accessGroupId ||
            resource !== `${origin}/mcp/${accessGroupId}`
          ) {
            throw new OperationError(
              "INVALID_ENROLLMENT",
              "This public ingress authorizes only its configured Access Group.",
            );
          }
          return service.createAuthorization(
            id,
            groupId,
            generation,
            clientId,
            resource,
            label,
          );
        },
      };
    },
  };
}
