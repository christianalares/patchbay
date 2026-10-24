import { AsyncLocalStorage } from "node:async_hooks";
import { hkdfSync } from "node:crypto";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { ownerLoginSchema } from "@patchbay/contracts";
import { betterAuth } from "better-auth";
import { eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { BackupFence } from "./backup-fence.js";
import {
  type createOwnerService,
  invalidCredentials,
  OwnerFailure,
} from "./owner.js";
import * as schema from "./schema.js";

export function createOwnerAuthentication(
  db: BetterSQLite3Database,
  key: Buffer,
  installationId: string,
  origin: string,
  ownerService: ReturnType<typeof createOwnerService>,
  work: BackupFence,
) {
  function binding() {
    const currentOwner = db.select().from(schema.owner).get();
    const currentInstallation = db.select().from(schema.installation).get();
    if (!currentOwner || !currentInstallation?.authorityEpoch) {
      return null;
    }
    return { ...currentOwner, epoch: currentInstallation.authorityEpoch };
  }

  const epoch = db.select().from(schema.installation).get()?.authorityEpoch;
  if (!epoch) {
    throw new OwnerFailure(
      "AUTHORITY_UNAVAILABLE",
      "Owner authority is unavailable. Check the installation state.",
    );
  }
  const secret = Buffer.from(
    hkdfSync(
      "sha256",
      key,
      Buffer.from(`${installationId}\0${epoch}`),
      "patchbay-owner-auth-v1",
      32,
    ),
  ).toString("base64url");
  const loginBinding = new AsyncLocalStorage<
    NonNullable<ReturnType<typeof binding>>
  >();
  const auth = betterAuth({
    appName: "Patchbay Owner",
    baseURL: origin,
    basePath: "/api/auth",
    secret,
    trustedOrigins: [origin],
    database: drizzleAdapter(db, { provider: "sqlite", schema }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 15,
      maxPasswordLength: 128,
    },
    session: {
      expiresIn: 604800,
      disableSessionRefresh: true,
      deferSessionRefresh: true,
      cookieCache: { enabled: false },
      additionalFields: {
        ownerGeneration: { type: "number", required: true, input: false },
        authorityEpoch: { type: "string", required: true, input: false },
      },
    },
    advanced: {
      cookiePrefix: "patchbay-owner",
      useSecureCookies: new URL(origin).protocol === "https:",
      trustedProxyHeaders: false,
      ipAddress: { disableIpTracking: true },
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", path: "/" },
    },
    logger: { disabled: true },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            const observed = loginBinding.getStore();
            const current = binding();
            if (
              !observed ||
              !current ||
              current.userId !== session.userId ||
              current.generation !== observed.generation ||
              current.epoch !== observed.epoch
            ) {
              return false;
            }
            return {
              data: {
                ...session,
                ownerGeneration: observed.generation,
                authorityEpoch: observed.epoch,
              },
            };
          },
        },
      },
    },
  });

  return {
    auth,
    async login<T>(
      input: unknown,
      peer: string,
      authenticate: (
        credentials: typeof ownerLoginSchema._output,
      ) => Promise<T>,
    ) {
      return work.run(async () => {
        ownerService.reserveAttempt("password", peer);
        const parsed = ownerLoginSchema.safeParse(input);
        if (!parsed.success) {
          throw invalidCredentials();
        }
        const observed = binding();
        if (!observed) {
          throw invalidCredentials();
        }
        return loginBinding.run(observed, () => authenticate(parsed.data));
      });
    },
    sessionBinding(proof: Awaited<ReturnType<typeof auth.api.getSession>>) {
      this.currentOwner(proof);
      const current = binding();
      if (!proof || !current) {
        throw unauthorized();
      }
      return {
        ownerId: current.userId,
        generation: current.generation,
        sessionId: proof.session.id,
        epoch: current.epoch,
      };
    },
    currentOwner(proof: Awaited<ReturnType<typeof auth.api.getSession>>) {
      const current = binding();
      const session = proof
        ? db
            .select()
            .from(schema.session)
            .where(eq(schema.session.id, proof.session.id))
            .get()
        : null;
      if (
        !proof ||
        !session ||
        !current ||
        proof.user.id !== current.userId ||
        session.userId !== current.userId ||
        session.ownerGeneration !== current.generation ||
        session.authorityEpoch !== current.epoch ||
        session.expiresAt.getTime() <= Date.now() ||
        session.token !== proof.session.token
      ) {
        throw unauthorized();
      }
      const savedUser = db
        .select()
        .from(schema.user)
        .where(eq(schema.user.id, current.userId))
        .get();
      if (!savedUser) {
        throw unauthorized();
      }
      return {
        installationId,
        ownerId: current.userId,
        identifier: savedUser.email,
      };
    },
  };
}

function unauthorized() {
  return new OwnerFailure("UNAUTHORIZED", "Sign in as the Owner to continue.");
}
export type OwnerAuthentication = ReturnType<typeof createOwnerAuthentication>;
