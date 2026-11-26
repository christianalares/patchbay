import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import {
  browserOwnerSetupSchema,
  ownerChangeSchema,
  ownerSetupSchema,
} from "@patchbay/contracts";
import { isOperationError, OperationError, tryCatch } from "@patchbay/utils";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { and, count, eq, gt, lt } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { BackupFence } from "./backup-fence.js";
import {
  account,
  collaborativeMode,
  installation,
  managementCredential,
  owner,
  ownerAttempt,
  ownerBootstrap,
  session,
  user,
} from "./schema.js";

export class OwnerFailure extends OperationError {
  constructor(
    code: string,
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(code, message);
  }
}

export function invalidCredentials() {
  return new OwnerFailure(
    "INVALID_CREDENTIALS",
    "The identifier or password is incorrect.",
  );
}

export function setupComplete() {
  return new OwnerFailure(
    "SETUP_COMPLETE",
    "The Owner already exists. Sign in to administer this installation.",
  );
}

export function createOwnerService(
  db: BetterSQLite3Database,
  installationId: string,
  work: BackupFence,
) {
  function assertOwnerMode() {
    if (db.select().from(collaborativeMode).get()) {
      throw new OwnerFailure(
        "FORBIDDEN",
        "Use Installation Operator setup for collaborative installations.",
      );
    }
  }

  function recoveryOwner() {
    assertOwnerMode();
    const current = db.select().from(owner).get();
    if (!current) {
      throw new OwnerFailure(
        "SETUP_REQUIRED",
        "No Owner exists. Use owner setup or owner bootstrap while the server is stopped.",
      );
    }
    const savedUser = db
      .select()
      .from(user)
      .where(eq(user.id, current.userId))
      .get();
    const credential = db
      .select()
      .from(account)
      .where(
        and(
          eq(account.userId, current.userId),
          eq(account.providerId, "credential"),
        ),
      )
      .get();
    if (
      !savedUser ||
      !credential?.password ||
      !Number.isSafeInteger(current.generation) ||
      current.generation < 1 ||
      current.generation === Number.MAX_SAFE_INTEGER
    ) {
      throw new OwnerFailure(
        "STATE_INCOMPATIBLE",
        "Owner state is incompatible. Restore matching complete state or use a compatible Patchbay version.",
      );
    }
    return {
      ...current,
      identifier: savedUser.email,
      credentialId: credential.id,
    };
  }

  function assertSetupRequired() {
    assertOwnerMode();
    if (db.select().from(owner).get()) {
      throw setupComplete();
    }
  }

  function codeDigest(code: string) {
    return createHash("sha256")
      .update(`patchbay-owner-bootstrap\0${installationId}\0${code}`)
      .digest();
  }

  function checkCode(code: string) {
    const saved = db.select().from(ownerBootstrap).get();
    const digest = codeDigest(code);
    if (
      !saved ||
      saved.expiresAt <= Date.now() ||
      !timingSafeEqual(Buffer.from(saved.digest, "hex"), digest)
    ) {
      throw new OwnerFailure(
        "INVALID_SETUP_CODE",
        "The setup code is invalid or expired. Issue a new code locally while the server is stopped.",
      );
    }
  }

  function reserveAttempt(purpose: "setup" | "password", peer: string) {
    work.assertWritable();

    db.transaction((tx) => {
      const now = Date.now();
      tx.delete(ownerAttempt)
        .where(lt(ownerAttempt.attemptedAt, now - 300_000))
        .run();
      const attempts = tx
        .select({ total: count() })
        .from(ownerAttempt)
        .where(eq(ownerAttempt.purpose, purpose))
        .get();
      const peerAttempts = tx
        .select({ total: count() })
        .from(ownerAttempt)
        .where(
          and(eq(ownerAttempt.purpose, purpose), eq(ownerAttempt.peer, peer)),
        )
        .get();
      if ((attempts?.total ?? 0) >= 10 || (peerAttempts?.total ?? 0) >= 30) {
        const first = tx
          .select()
          .from(ownerAttempt)
          .where(
            and(
              eq(ownerAttempt.purpose, purpose),
              gt(ownerAttempt.attemptedAt, now - 300_000),
            ),
          )
          .orderBy(ownerAttempt.attemptedAt)
          .get();
        const retry = Math.max(
          1,
          Math.ceil(((first?.attemptedAt ?? now) + 300_000 - now) / 1000),
        );
        throw new OwnerFailure(
          "RATE_LIMITED",
          "Too many attempts. Wait before trying again.",
          retry,
        );
      }
      tx.insert(ownerAttempt)
        .values({ id: randomUUID(), purpose, peer, attemptedAt: now })
        .run();
    });
  }

  async function create(input: unknown, code?: string) {
    return work.run(async () => {
      assertSetupRequired();
      const parsed = ownerSetupSchema.safeParse(input);
      if (!parsed.success) {
        throw new OwnerFailure(
          "INPUT_INVALID",
          "Enter a valid email-shaped identifier and a password of 15–128 characters.",
        );
      }
      if (code !== undefined) {
        checkCode(code);
      }
      const passwordHash = await hashPassword(parsed.data.password);
      db.transaction((tx) => {
        assertSetupRequired();
        if (code !== undefined) {
          checkCode(code);
        }
        const id = randomUUID();
        const now = new Date();
        tx.insert(user)
          .values({
            id,
            name: "Owner",
            email: parsed.data.identifier,
            emailVerified: false,
            createdAt: now,
            updatedAt: now,
          })
          .run();
        tx.insert(account)
          .values({
            id: randomUUID(),
            userId: id,
            accountId: id,
            providerId: "credential",
            password: passwordHash,
            createdAt: now,
            updatedAt: now,
          })
          .run();
        tx.insert(owner).values({ userId: id, generation: 1 }).run();
        tx.delete(ownerBootstrap).run();
      });
      return { setup: "complete" as const };
    });
  }

  async function verifyCurrentPassword(
    password: string,
    peer: string,
    authority?: OwnerAuthority,
  ) {
    return work.run(async () => {
      authority?.assert();
      reserveAttempt("password", peer);
      const observed = recoveryOwner();
      const credential = db
        .select()
        .from(account)
        .where(eq(account.id, observed.credentialId))
        .get();
      const epoch = db.select().from(installation).get()?.authorityEpoch;
      if (
        !credential?.password ||
        !epoch ||
        password.length < 1 ||
        password.length > 128
      ) {
        throw invalidCredentials();
      }
      const verifier = credential.password;
      const passwordMatches = await verifyPassword({
        hash: verifier,
        password,
      });
      if (!passwordMatches) {
        throw invalidCredentials();
      }
      const proof = {
        assert() {
          authority?.assert();
          const current = recoveryOwner();
          const currentEpoch = db
            .select()
            .from(installation)
            .get()?.authorityEpoch;
          const currentCredential = db
            .select()
            .from(account)
            .where(eq(account.id, current.credentialId))
            .get();
          if (
            current.userId !== observed.userId ||
            current.generation !== observed.generation ||
            currentEpoch !== epoch ||
            currentCredential?.password !== verifier
          ) {
            throw new OwnerFailure(
              "UNAUTHORIZED",
              "Owner authority changed. Authenticate again.",
            );
          }
        },
      };
      proof.assert();
      return proof;
    });
  }

  function replaceCredentials(
    input: typeof ownerSetupSchema._output,
    passwordHash: string,
    assert: () => void,
  ) {
    work.assertWritable();

    db.transaction((tx) => {
      assert();
      const current = recoveryOwner();
      const now = new Date();
      tx.update(user)
        .set({ email: input.identifier, updatedAt: now })
        .where(eq(user.id, current.userId))
        .run();
      tx.update(account)
        .set({ password: passwordHash, updatedAt: now })
        .where(eq(account.id, current.credentialId))
        .run();
      tx.update(owner)
        .set({ generation: current.generation + 1 })
        .where(eq(owner.singleton, 1))
        .run();
      tx.delete(session).where(eq(session.userId, current.userId)).run();
      tx.update(managementCredential)
        .set({ revokedAt: Date.now() })
        .where(eq(managementCredential.ownerId, current.userId))
        .run();
      tx.delete(ownerBootstrap).run();
    });
  }

  return {
    create,
    reserveAttempt,
    verifyCurrentPassword,
    summary(authority: OwnerAuthority) {
      authority.assert();
      const current = recoveryOwner();
      return {
        installationId,
        ownerId: current.userId,
        identifier: current.identifier,
      };
    },
    logoutAll(authority: OwnerAuthority) {
      work.assertWritable();

      authority.assert();
      db.delete(session).run();
      return { signedOut: true as const };
    },
    async change(authority: OwnerAuthority, input: unknown, peer: string) {
      return work.run(async () => {
        authority.assert();
        if (
          typeof input === "object" &&
          input !== null &&
          !("currentPassword" in input)
        ) {
          throw new OwnerFailure(
            "FORBIDDEN",
            "Changing Owner credentials requires current-password proof on this request.",
          );
        }
        const parsed = ownerChangeSchema.safeParse(input);
        if (!parsed.success) {
          throw new OwnerFailure(
            "INPUT_INVALID",
            "Enter your current password, a valid identifier and a replacement password of 15–128 characters.",
          );
        }
        const proof = await verifyCurrentPassword(
          parsed.data.currentPassword,
          peer,
          authority,
        );
        const passwordHash = await hashPassword(parsed.data.password);
        replaceCredentials(parsed.data, passwordHash, proof.assert);
        return { changed: true as const, signInRequired: true as const };
      });
    },
    async verifyLocalPassword(password: string) {
      return verifyCurrentPassword(password, "stopped-local-cli");
    },
    recoveryIdentifier() {
      return recoveryOwner().identifier;
    },
    async recover(input: unknown) {
      return work.run(async () => {
        const observed = recoveryOwner();
        const parsed = ownerSetupSchema.safeParse(input);
        if (!parsed.success) {
          throw new OwnerFailure(
            "INPUT_INVALID",
            "Enter a valid email-shaped identifier and a password of 15–128 characters.",
          );
        }
        const passwordHash = await hashPassword(parsed.data.password);
        const [error] = await tryCatch(() => {
          return replaceCredentials(parsed.data, passwordHash, () => {
            const current = recoveryOwner();
            if (
              current.userId !== observed.userId ||
              current.generation !== observed.generation
            ) {
              throw new OwnerFailure(
                "OWNER_CHANGED",
                "Owner credentials changed. Retry recovery with the server stopped.",
              );
            }
          });
        });
        if (error) {
          if (isOperationError(error)) {
            throw error;
          }
          throw new OwnerFailure(
            "RECOVERY_FAILED",
            "Recovery could not be committed. Previous Owner credentials remain in place; check writable storage and retry with the server stopped.",
          );
        }
        return { recovered: true as const };
      });
    },
    issueBootstrap() {
      assertSetupRequired();
      const code = `pb_setup_${randomBytes(32).toString("base64url")}`;
      const expiresAt = Date.now() + 900_000;
      db.insert(ownerBootstrap)
        .values({ digest: codeDigest(code).toString("hex"), expiresAt })
        .onConflictDoUpdate({
          target: ownerBootstrap.singleton,
          set: { digest: codeDigest(code).toString("hex"), expiresAt },
        })
        .run();
      return { code, expiresAt: new Date(expiresAt).toISOString() };
    },
    async setup(input: unknown, peer: string) {
      assertSetupRequired();
      reserveAttempt("setup", peer);
      const parsed = browserOwnerSetupSchema.safeParse(input);
      if (!parsed.success) {
        throw new OwnerFailure(
          "INPUT_INVALID",
          "Enter a setup code, valid identifier and a password of 15–128 characters.",
        );
      }
      return create(parsed.data, parsed.data.code);
    },
  };
}

export type OwnerAuthority = { assert: () => void; updateBinding?: string };
