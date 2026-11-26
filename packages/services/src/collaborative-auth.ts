import { AsyncLocalStorage } from "node:async_hooks";
import { hkdfSync, randomUUID } from "node:crypto";
import {
  type OperatorProofPurpose,
  operatorConfirmationSchema,
  personalWorkspaceSchema,
} from "@patchbay/contracts";
import { OperationError } from "@patchbay/utils";
import {
  betterAuth,
  type OAuth2Tokens,
  type OAuthAccountKeyContext,
} from "better-auth";
import {
  APIError,
  addOAuthServerContext,
  createAuthMiddleware,
  getOAuthState,
} from "better-auth/api";
import { parseCookies } from "better-auth/cookies";
import { organization } from "better-auth/plugins/organization";
import { github } from "better-auth/social-providers";
import { and, eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { createCollaborativeAuthDatabase } from "./collaborative-auth-database.js";
import {
  collaborativeAccount,
  collaborativeUser,
  workspace,
} from "./collaborative-schema.js";
import {
  createCollaborativeWorkspaces,
  findPersonalWorkspace,
} from "./collaborative-workspaces.js";
import { readGitHubIdentity } from "./github-identity.js";
import type { OperatorSetup } from "./operator-setup.js";

export function createCollaborativeAuthentication(
  db: BetterSQLite3Database,
  key: Buffer,
  installationId: string,
  authorityEpoch: string,
  setup: OperatorSetup,
  config: { origin: string; clientId: string; clientSecret: string },
) {
  const { origin, clientId, clientSecret } = config;
  const secureCookies = new URL(origin).protocol === "https:";
  const setupCookieName = secureCookies
    ? "__Host-patchbay-operator-setup"
    : "patchbay-operator-setup";
  const secret = Buffer.from(
    hkdfSync(
      "sha256",
      key,
      Buffer.from(`${installationId}\0${authorityEpoch}`),
      "patchbay-collaborative-auth-v1",
      32,
    ),
  ).toString("base64url");
  const persistence = createCollaborativeAuthDatabase(db);
  const flow = new AsyncLocalStorage<{
    browser?: string | undefined;
    startContinuation?: string | undefined;
    callbackContinuation?: string;
  }>();

  function callbackSetup(browser: string | undefined, continuation: unknown) {
    return typeof continuation === "string"
      ? setup.validContinuation(browser, continuation)
      : null;
  }

  function setupBrowser(headers: Headers) {
    return parseCookies(headers.get("cookie") ?? "").get(setupCookieName);
  }

  async function getUserInfo(tokens: OAuth2Tokens) {
    const requestFlow = flow.getStore();
    const state = await getOAuthState();
    const continuation = state?.serverContext?.operatorSetup;
    if (!requestFlow || !tokens.accessToken) {
      return null;
    }
    if (continuation !== undefined) {
      const checked = callbackSetup(requestFlow.browser, continuation);
      if (!checked) {
        return null;
      }
      requestFlow.callbackContinuation = checked;
    }

    const identity = await readGitHubIdentity(tokens.accessToken);
    if (!identity) {
      return null;
    }

    const registered = await persistence.serialize(() => {
      return db
        .select({
          email: collaborativeUser.email,
          emailVerified: collaborativeUser.emailVerified,
        })
        .from(collaborativeAccount)
        .innerJoin(
          collaborativeUser,
          eq(collaborativeAccount.userId, collaborativeUser.id),
        )
        .where(
          and(
            eq(collaborativeAccount.providerId, "github"),
            eq(collaborativeAccount.accountId, identity.id),
          ),
        )
        .get();
    });
    // The saved address and its verification flag describe the local User.
    // Only identity.verifiedPrimary reflects the current GitHub email response.
    const email = registered?.email ?? identity.verifiedPrimary;
    if (!email) {
      return null;
    }

    return {
      user: {
        name: identity.login,
        email,
        emailVerified:
          registered?.emailVerified ?? identity.verifiedPrimary !== undefined,
      },
      data: { id: identity.id },
    };
  }

  const provider = {
    ...github({ clientId, clientSecret, overrideUserInfoOnSignIn: true }),
    accountSubject({ profile }: OAuthAccountKeyContext<{ id: string }>) {
      return profile.id;
    },
    getUserInfo,
  };
  const auth = betterAuth({
    appName: "Patchbay",
    baseURL: origin,
    basePath: "/api/auth",
    secret,
    trustedOrigins: [origin],
    database: persistence.adapter,
    plugins: [
      organization({ creatorRole: "owner" }),
      {
        id: "patchbay-github-identity",
        init(context) {
          return {
            context: {
              socialProviders: [...context.socialProviders, provider],
            },
          };
        },
      },
    ],
    account: {
      accountLinking: { enabled: false, disableImplicitLinking: true },
      updateAccountOnSignIn: false,
      storeStateStrategy: "database",
      storeAccountCookie: false,
    },
    session: {
      expiresIn: 604800,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
      additionalFields: {
        setupContinuationId: { type: "string", required: false, input: false },
      },
    },
    advanced: {
      cookiePrefix: "patchbay-identity",
      useSecureCookies: secureCookies,
      trustedProxyHeaders: false,
      ipAddress: { disableIpTracking: true },
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", path: "/" },
    },
    logger: { disabled: true },
    telemetry: { enabled: false },
    onAPIError: { errorURL: `${origin}/login` },
    hooks: {
      before: createAuthMiddleware(async ({ path }) => {
        const continuation = flow.getStore()?.startContinuation;
        if (path === "/sign-in/social" && continuation) {
          await addOAuthServerContext({ operatorSetup: continuation });
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const requestFlow = flow.getStore();
            const continuation = requestFlow?.callbackContinuation;
            const valid = continuation
              ? callbackSetup(requestFlow?.browser, continuation)
              : setup.allowsPublicSignup();
            if (!requestFlow || !user.emailVerified || !valid) {
              throw new APIError("FORBIDDEN", { code: "SIGNUP_CLOSED" });
            }
          },
        },
      },
      account: {
        create: {
          before: async (account) => {
            // This hook runs in the same adapter transaction as OAuth registration.
            db.insert(workspace)
              .values({ id: randomUUID(), personalOwnerId: account.userId })
              .run();
            return {
              data: {
                accessToken: null,
                refreshToken: null,
                idToken: null,
                accessTokenExpiresAt: null,
                refreshTokenExpiresAt: null,
              },
            };
          },
        },
      },
      session: {
        create: {
          before: async () => {
            const requestFlow = flow.getStore();
            const continuation = requestFlow?.callbackContinuation;
            if (
              !requestFlow ||
              (continuation &&
                !callbackSetup(requestFlow.browser, continuation))
            ) {
              return false;
            }
            return { data: { setupContinuationId: continuation ?? null } };
          },
        },
      },
    },
  });

  function session(headers: Headers) {
    return auth.api.getSession({
      headers: authHeaders(headers),
      query: { disableCookieCache: true, disableRefresh: true },
    });
  }

  function workspaceOperations(headers: Headers) {
    return createCollaborativeWorkspaces(db, persistence, {
      async requireUser() {
        const proof = headers.has("authorization")
          ? null
          : await session(headers);
        if (!proof) {
          throw new OperationError(
            "UNAUTHORIZED",
            "Sign in with GitHub to continue.",
          );
        }
        return proof.user.id;
      },
      createOrganization(name, slug) {
        // The selected Workspace belongs to the current request, not the session.
        return auth.api.createOrganization({
          headers: authHeaders(headers),
          body: { name, slug, keepCurrentActiveOrganization: true },
        });
      },
      renameOrganization(id, name) {
        return auth.api.updateOrganization({
          headers: authHeaders(headers),
          body: { organizationId: id, data: { name } },
        });
      },
    });
  }

  const workspaces = {
    list(headers: Headers) {
      return workspaceOperations(headers).list();
    },
    inspect(input: unknown, headers: Headers, expectedPersonalId?: string) {
      return workspaceOperations(headers).inspect(input, expectedPersonalId);
    },
    create(input: unknown, headers: Headers) {
      return workspaceOperations(headers).create(input);
    },
    rename(id: string, input: unknown, headers: Headers) {
      return workspaceOperations(headers).rename(id, input);
    },
  };

  async function currentWorkspace(headers: Headers) {
    const proof = await session(headers);
    if (!proof) {
      return null;
    }

    const personal = await persistence.serialize(() => {
      return findPersonalWorkspace(db, proof.user.id);
    });
    if (!personal) {
      return null;
    }

    return personalWorkspaceSchema.parse({
      id: personal.id,
      email: proof.user.email,
      githubLogin: proof.user.name,
      installationOperator: setup.currentOperator()?.userId === proof.user.id,
    });
  }

  function startGithub(
    headers: Headers,
    proof?: { id: string; purpose: OperatorProofPurpose },
  ) {
    const callback = proof ? `/${proof.purpose}/confirm` : "/workspaces";
    const error = proof ? `/${proof.purpose}` : "/login";
    return flow.run({ startContinuation: proof?.id }, () => {
      return auth.api.signInSocial({
        headers: authHeaders(headers),
        body: {
          provider: "github",
          callbackURL: `${origin}${callback}`,
          errorCallbackURL: `${origin}${error}`,
          disableRedirect: true,
        },
        asResponse: true,
      });
    });
  }

  return {
    setupCookieName,
    currentWorkspace,
    workspaces,
    configurePublicSignup(input: unknown, headers: Headers) {
      return persistence.transaction(async () => {
        const proof = headers.has("authorization")
          ? null
          : await session(headers);
        if (!proof) {
          throw new OperationError(
            "UNAUTHORIZED",
            "Sign in with GitHub to continue.",
          );
        }
        if (setup.currentOperator()?.userId !== proof.user.id) {
          throw new OperationError(
            "FORBIDDEN",
            "Only the Installation Operator can change public signup.",
          );
        }
        return setup.configurePublicSignup(input);
      });
    },
    async readConfirmation(purpose: OperatorProofPurpose, headers: Headers) {
      const proof = await session(headers);
      if (!proof) {
        return null;
      }
      const githubAccountId = setup.pendingAccount(
        purpose,
        setupBrowser(headers),
        proof.session.id,
        proof.user.id,
      );
      return githubAccountId
        ? operatorConfirmationSchema.parse({
            email: proof.user.email,
            githubLogin: proof.user.name,
            githubAccountId,
          })
        : null;
    },
    async confirm(
      purpose: OperatorProofPurpose,
      input: unknown,
      headers: Headers,
    ) {
      const proof = await session(headers);
      if (!proof) {
        throw new OperationError(
          "UNAUTHORIZED",
          "Sign in with GitHub to continue.",
        );
      }
      await persistence.serialize(() => {
        return setup.confirm(
          purpose,
          input,
          setupBrowser(headers),
          proof.session.id,
          proof.user.id,
        );
      });
    },
    async startOperatorProof(
      purpose: OperatorProofPurpose,
      input: unknown,
      headers: Headers,
      peer: string,
    ) {
      const continuation = await persistence.serialize(() => {
        return setup.begin(purpose, input, peer);
      });
      const response = await startGithub(headers, {
        id: continuation.id,
        purpose,
      });
      return { response, browser: continuation.browser };
    },
    startLogin(headers: Headers) {
      return startGithub(headers);
    },
    callback(request: Request) {
      const incoming = new URL(request.url);
      const callback = new Request(
        `${origin}/api/auth/callback/github${incoming.search}`,
        {
          headers: authHeaders(request.headers),
        },
      );
      const browser = setupBrowser(request.headers);
      return flow.run({ browser }, () => auth.handler(callback));
    },
    logout(headers: Headers) {
      return auth.api.signOut({
        headers: authHeaders(headers),
        asResponse: true,
      });
    },
  };
}

function authHeaders(headers: Headers) {
  const sanitized = new Headers();
  for (const name of ["cookie", "origin", "user-agent"]) {
    const value = headers.get(name);
    if (value !== null) {
      sanitized.set(name, value);
    }
  }
  return sanitized;
}

export type CollaborativeAuthentication = ReturnType<
  typeof createCollaborativeAuthentication
>;
