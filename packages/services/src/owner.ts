import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { browserOwnerSetupSchema, ownerSetupSchema } from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { hashPassword } from "better-auth/crypto";
import { and, count, eq, gt, lt } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import {
  account,
  owner,
  ownerAttempt,
  ownerBootstrap,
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
) {
  function assertSetupRequired() {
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
  }

  return {
    create,
    reserveAttempt,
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
