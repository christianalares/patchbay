import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  managementCredentialCreateSchema,
  managementCredentialIdSchema,
} from "@patchbay/contracts";
import { eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { BackupFence } from "./backup-fence.js";
import {
  type createOwnerService,
  type OwnerAuthority,
  OwnerFailure,
} from "./owner.js";
import { installation, managementCredential, owner } from "./schema.js";

export function createManagementService(
  db: BetterSQLite3Database,
  installationId: string,
  ownerService: ReturnType<typeof createOwnerService>,
  work: BackupFence,
) {
  function binding() {
    const current = db.select().from(owner).get();
    const epoch = db.select().from(installation).get()?.authorityEpoch;
    if (!current || !epoch) {
      throw unauthorized();
    }
    return { ...current, epoch };
  }
  function digest(id: string, token: string) {
    return createHash("sha256")
      .update(`patchbay-management-v1\0${installationId}\0${id}\0${token}`)
      .digest();
  }
  function summary(saved: typeof managementCredential.$inferSelect) {
    return {
      id: saved.id,
      label: saved.label,
      createdAt: new Date(saved.createdAt).toISOString(),
      expiresAt: new Date(saved.expiresAt).toISOString(),
      revokedAt:
        saved.revokedAt === null
          ? null
          : new Date(saved.revokedAt).toISOString(),
      lastUsedAt:
        saved.lastUsedAt === null
          ? null
          : new Date(saved.lastUsedAt).toISOString(),
    };
  }
  return {
    authenticate(token: string, touch = true) {
      if (touch) {
        work.assertWritable();
      }

      const parsed = /^pb_manage_([a-f0-9]{32})\.([A-Za-z0-9_-]{43})$/.exec(
        token,
      );
      const id = parsed?.[1] ?? "";
      const supplied = digest(id, token);
      function assert() {
        const current = binding();
        const saved = db
          .select()
          .from(managementCredential)
          .where(eq(managementCredential.id, id))
          .get();
        const expected = saved
          ? Buffer.from(saved.digest, "hex")
          : Buffer.alloc(32);
        const validDigest =
          expected.length === supplied.length &&
          timingSafeEqual(expected, supplied);
        if (
          !parsed ||
          !saved ||
          !validDigest ||
          saved.ownerId !== current.userId ||
          saved.ownerGeneration !== current.generation ||
          saved.authorityEpoch !== current.epoch ||
          saved.revokedAt !== null ||
          saved.expiresAt <= Date.now()
        ) {
          throw unauthorized();
        }
        return saved;
      }
      const saved = assert();
      if (touch) {
        db.update(managementCredential)
          .set({ lastUsedAt: Date.now() })
          .where(eq(managementCredential.id, id))
          .run();
      }
      const authority = {
        updateBinding: JSON.stringify([
          "management",
          saved.id,
          saved.ownerId,
          saved.ownerGeneration,
          saved.authorityEpoch,
        ]),
        assert() {
          assert();
        },
      };
      return { authority, credential: summary(saved) };
    },
    list(authority: OwnerAuthority) {
      authority.assert();
      return db.select().from(managementCredential).all().map(summary);
    },
    async create(authority: OwnerAuthority, input: unknown, peer: string) {
      return work.run(async () => {
        authority.assert();
        if (
          typeof input === "object" &&
          input !== null &&
          !("password" in input)
        ) {
          throw new OwnerFailure(
            "FORBIDDEN",
            "Issuing a Management Credential requires current-password proof on this request.",
          );
        }
        const parsed = managementCredentialCreateSchema.safeParse(input);
        if (!parsed.success) {
          throw new OwnerFailure(
            "INPUT_INVALID",
            "Enter a credential name, expiry of 1–90 days and your current password.",
          );
        }
        const proof = await ownerService.verifyCurrentPassword(
          parsed.data.password,
          peer,
          authority,
        );
        const id = randomBytes(16).toString("hex");
        const token = `pb_manage_${id}.${randomBytes(32).toString("base64url")}`;
        const createdAt = Date.now();
        const saved = db.transaction((tx) => {
          proof.assert();
          const current = binding();
          const values = {
            id,
            digest: digest(id, token).toString("hex"),
            label: parsed.data.label,
            ownerId: current.userId,
            ownerGeneration: current.generation,
            authorityEpoch: current.epoch,
            createdAt,
            expiresAt: createdAt + parsed.data.days * 86_400_000,
            revokedAt: null,
            lastUsedAt: null,
          };
          tx.insert(managementCredential).values(values).run();
          return values;
        });
        return { credential: summary(saved), token };
      });
    },
    revoke(authority: OwnerAuthority, input: unknown) {
      work.assertWritable();

      authority.assert();
      const parsed = managementCredentialIdSchema.safeParse(input);
      if (!parsed.success) {
        throw new OwnerFailure(
          "INPUT_INVALID",
          "Select a Management Credential to revoke.",
        );
      }
      db.update(managementCredential)
        .set({ revokedAt: Date.now() })
        .where(eq(managementCredential.id, parsed.data.id))
        .run();
      return { revoked: true as const };
    },
  };
}
function unauthorized() {
  return new OwnerFailure(
    "UNAUTHORIZED",
    "Management Credential is invalid, expired or revoked. Enroll a new credential from Settings → CLI access.",
  );
}
