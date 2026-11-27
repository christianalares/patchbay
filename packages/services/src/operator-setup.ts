import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import {
  type OperatorProofPurpose,
  operatorConfirmationInputSchema,
  operatorSetupSchema,
  publicSignupSettingsSchema,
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

function invalidProof(purpose: OperatorProofPurpose) {
  return new OperationError(
    purpose === "setup" ? "INVALID_SETUP_CODE" : "INVALID_RECOVERY_CODE",
    `The ${purpose} code is invalid or expired. Issue a new code locally with Patchbay stopped.`,
  );
}

export function createOperatorSetup(
  db: BetterSQLite3Database,
  installationId: string,
  reserveAttempt: ReturnType<typeof createOwnerService>["reserveAttempt"],
) {
  function digest(
    purpose: "code" | "recovery-code" | "browser",
    value: string,
  ) {
    return createHash("sha256")
      .update(
        `patchbay-operator-setup-v1\0${installationId}\0${purpose}\0${value}`,
      )
      .digest("hex");
  }

  function codeDigest(purpose: OperatorProofPurpose, code: string) {
    // Retain the setup digest domain so already issued claim codes still work.
    return digest(purpose === "setup" ? "code" : "recovery-code", code);
  }

  function currentOperator() {
    return db.select().from(installationOperator).get();
  }

  function requireOperatorState(purpose: OperatorProofPurpose) {
    const current = currentOperator();
    if (purpose === "setup" && current) {
      throw new OperationError(
        "SETUP_COMPLETE",
        "An Installation Operator is already linked.",
      );
    }
    if (purpose === "recovery" && !current) {
      throw new OperationError(
        "SETUP_REQUIRED",
        "Claim the installation before recovering Installation Operator access.",
      );
    }
    return current;
  }

  function activeProof(generation: number) {
    const proof = db.select().from(operatorSetupProof).get();
    return proof &&
      proof.generation === generation &&
      proof.expiresAt > Date.now()
      ? proof
      : null;
  }

  function validContinuation(
    browser: string | undefined,
    id: string,
    expectedPurpose?: OperatorProofPurpose,
  ) {
    if (!browser || !/^[A-Za-z0-9_-]{43}$/.test(browser)) {
      return null;
    }
    const current = currentOperator();
    // Generation zero is reserved for the initial installation claim.
    const purpose = current ? "recovery" : "setup";
    const proof = activeProof(current?.generation ?? 0);
    if (!proof || (expectedPurpose && purpose !== expectedPurpose)) {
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
    purpose: OperatorProofPurpose,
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
      !validContinuation(browser, session.continuationId, purpose)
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
    configurePublicSignup(input: unknown) {
      const settings = publicSignupSettingsSchema.safeParse(input);
      if (!settings.success) {
        throw new OperationError(
          "INPUT_INVALID",
          "Submit only the publicSignup setting as a boolean.",
        );
      }
      db.update(collaborativeMode)
        .set(settings.data)
        .where(eq(collaborativeMode.singleton, 1))
        .run();
      return settings.data;
    },
    validContinuation,
    async issue(
      purpose: OperatorProofPurpose,
      deliver: (code: string) => Promise<void>,
    ) {
      const current = requireOperatorState(purpose);
      const command = purpose === "setup" ? "setup" : "recover";
      const code = `pb_operator_${command}_${randomBytes(32).toString("base64url")}`;
      // The stopped CLI holds the installation lock through delivery and commit.
      await deliver(code);

      const expiresAt = Date.now() + 15 * 60 * 1000;
      const proof = {
        digest: codeDigest(purpose, code),
        expiresAt,
        generation: current?.generation ?? 0,
      };
      db.transaction((tx) => {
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
    begin(purpose: OperatorProofPurpose, input: unknown, peer: string) {
      const current = requireOperatorState(purpose);
      reserveAttempt("setup", peer);
      const parsed = operatorSetupSchema.safeParse(input);
      const proof = activeProof(current?.generation ?? 0);
      if (
        !parsed.success ||
        !proof ||
        !timingSafeEqual(
          Buffer.from(proof.digest, "hex"),
          Buffer.from(codeDigest(purpose, parsed.data.code), "hex"),
        )
      ) {
        throw invalidProof(purpose);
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
      purpose: OperatorProofPurpose,
      input: unknown,
      browser: string | undefined,
      sessionId: string,
      userId: string,
    ) {
      const requested = operatorConfirmationInputSchema.safeParse(input);
      if (!requested.success) {
        throw new OperationError(
          "INPUT_INVALID",
          "Confirm the GitHub account shown on the confirmation page.",
        );
      }

      db.transaction((tx) => {
        const current = requireOperatorState(purpose);
        const githubAccountId = pendingAccount(
          purpose,
          browser,
          sessionId,
          userId,
        );
        if (!githubAccountId) {
          throw invalidProof(purpose);
        }
        if (githubAccountId !== requested.data.githubAccountId) {
          throw new OperationError(
            purpose === "setup"
              ? "SETUP_ACCOUNT_CHANGED"
              : "RECOVERY_ACCOUNT_CHANGED",
            "The GitHub account has changed. Reload the confirmation page and review the account.",
          );
        }

        if (current?.userId === userId) {
          throw new OperationError(
            "OPERATOR_ACCOUNT_UNCHANGED",
            "This GitHub account is already the Installation Operator. Continue recovery with a different account.",
          );
        }

        const binding = { userId, generation: (current?.generation ?? 0) + 1 };
        tx.insert(installationOperator)
          .values(binding)
          .onConflictDoUpdate({
            target: installationOperator.singleton,
            set: binding,
          })
          .run();
        tx.delete(operatorSetupProof).run();
        tx.delete(operatorSetupContinuation).run();
      });
    },
  };
}

export type OperatorSetup = ReturnType<typeof createOperatorSetup>;
