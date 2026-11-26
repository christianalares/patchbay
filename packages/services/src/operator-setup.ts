import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import {
  operatorConfirmationInputSchema,
  operatorSetupSchema,
} from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import { and, eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import {
  collaborativeAccount,
  collaborativeMode,
  collaborativeSession,
  installationOperator,
  operatorSetupContinuation,
  operatorSetupProof,
} from "./collaborative-schema.js";
import type { createOwnerService } from "./owner.js";

export function invalidOperatorSetup() {
  return new OperationError(
    "INVALID_SETUP_CODE",
    "The setup code is invalid or expired. Issue a new code locally with Patchbay stopped.",
  );
}

export function createOperatorSetup(
  db: BetterSQLite3Database,
  installationId: string,
  reserveAttempt: ReturnType<typeof createOwnerService>["reserveAttempt"],
) {
  function digest(purpose: "code" | "browser", value: string) {
    return createHash("sha256")
      .update(
        `patchbay-operator-setup-v1\0${installationId}\0${purpose}\0${value}`,
      )
      .digest("hex");
  }

  function currentOperator() {
    return db.select().from(installationOperator).get();
  }

  function assertSetupRequired() {
    if (currentOperator()) {
      throw new OperationError(
        "SETUP_COMPLETE",
        "An Installation Operator is already linked.",
      );
    }
  }

  function validContinuation(browser: string | undefined, id: string) {
    if (!browser || !/^[A-Za-z0-9_-]{43}$/.test(browser) || currentOperator()) {
      return null;
    }

    const proof = db.select().from(operatorSetupProof).get();
    if (!proof || proof.expiresAt <= Date.now() || proof.generation !== 0) {
      return null;
    }

    const continuation = db
      .select()
      .from(operatorSetupContinuation)
      .where(
        eq(operatorSetupContinuation.browserDigest, digest("browser", browser)),
      )
      .get();
    if (
      !continuation ||
      continuation.id !== id ||
      continuation.proofDigest !== proof.digest ||
      continuation.generation !== proof.generation
    ) {
      return null;
    }

    return continuation.id;
  }

  function pendingAccount(
    browser: string | undefined,
    sessionId: string,
    userId: string,
  ) {
    const session = db
      .select({
        userId: collaborativeSession.userId,
        expiresAt: collaborativeSession.expiresAt,
        continuationId: collaborativeSession.setupContinuationId,
        githubAccountId: collaborativeAccount.accountId,
      })
      .from(collaborativeSession)
      .innerJoin(
        collaborativeAccount,
        and(
          eq(collaborativeAccount.userId, collaborativeSession.userId),
          eq(collaborativeAccount.providerId, "github"),
        ),
      )
      .where(eq(collaborativeSession.id, sessionId))
      .get();
    if (
      !session?.continuationId ||
      session.userId !== userId ||
      session.expiresAt.getTime() <= Date.now() ||
      !validContinuation(browser, session.continuationId)
    ) {
      return null;
    }
    return session.githubAccountId;
  }

  return {
    currentOperator,
    pendingAccount,
    allowsPublicSignup() {
      return db.select().from(collaborativeMode).get()?.publicSignup === true;
    },
    configurePublicSignup(publicSignup: boolean) {
      db.update(collaborativeMode)
        .set({ publicSignup })
        .where(eq(collaborativeMode.singleton, 1))
        .run();
      return { publicSignup };
    },
    validContinuation,
    async issue(deliver: (code: string) => Promise<void>) {
      assertSetupRequired();
      const code = `pb_operator_setup_${randomBytes(32).toString("base64url")}`;
      // The stopped CLI holds the installation lock through delivery and commit.
      await deliver(code);

      const expiresAt = Date.now() + 15 * 60 * 1000;
      const proof = { digest: digest("code", code), expiresAt, generation: 0 };
      db.transaction((tx) => {
        assertSetupRequired();
        tx.delete(operatorSetupContinuation).run();
        tx.insert(operatorSetupProof)
          .values(proof)
          .onConflictDoUpdate({
            target: operatorSetupProof.singleton,
            set: proof,
          })
          .run();
      });
      return { expiresAt: new Date(expiresAt).toISOString() };
    },
    begin(input: unknown, peer: string) {
      assertSetupRequired();
      reserveAttempt("setup", peer);
      const parsed = operatorSetupSchema.safeParse(input);
      const proof = db.select().from(operatorSetupProof).get();
      if (
        !parsed.success ||
        !proof ||
        proof.expiresAt <= Date.now() ||
        !timingSafeEqual(
          Buffer.from(proof.digest, "hex"),
          Buffer.from(digest("code", parsed.data.code), "hex"),
        )
      ) {
        throw invalidOperatorSetup();
      }

      const browser = randomBytes(32).toString("base64url");
      const id = randomUUID();
      db.insert(operatorSetupContinuation)
        .values({
          id,
          browserDigest: digest("browser", browser),
          proofDigest: proof.digest,
          generation: proof.generation,
        })
        .run();
      return { browser, id };
    },
    confirm(
      input: unknown,
      browser: string | undefined,
      sessionId: string,
      userId: string,
    ) {
      const requested = operatorConfirmationInputSchema.safeParse(input);
      if (!requested.success) {
        throw new OperationError(
          "INPUT_INVALID",
          "Confirm the GitHub account shown on the setup page.",
        );
      }

      db.transaction((tx) => {
        assertSetupRequired();
        const githubAccountId = pendingAccount(browser, sessionId, userId);
        if (!githubAccountId) {
          throw invalidOperatorSetup();
        }
        if (githubAccountId !== requested.data.githubAccountId) {
          throw new OperationError(
            "SETUP_ACCOUNT_CHANGED",
            "The GitHub account has changed. Reload the confirmation page and review the account.",
          );
        }

        tx.insert(installationOperator).values({ userId, generation: 1 }).run();
        tx.delete(operatorSetupProof).run();
        tx.delete(operatorSetupContinuation).run();
      });
    },
  };
}

export type OperatorSetup = ReturnType<typeof createOperatorSetup>;
