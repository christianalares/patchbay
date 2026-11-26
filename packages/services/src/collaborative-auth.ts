import { AsyncLocalStorage } from "node:async_hooks";
import { hkdfSync, randomUUID } from "node:crypto";
import {
  consumerInteractionPath,
  type OperatorProofPurpose,
  operatorConfirmationSchema,
  personalWorkspaceSchema,
  workspaceIdSchema,
  workspaceInvitationPath,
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
import type { createCollaborativeAuthDatabase } from "./collaborative-auth-database.js";
import {
  collaborativeAccount,
  collaborativeUser,
  workspace,
} from "./collaborative-schema.js";
import {
  createCollaborativeWorkspaces,
  findPersonalWorkspace,
  githubPersonalWorkspace,
  requireWorkspaceAccess,
} from "./collaborative-workspaces.js";
import type { WorkspaceConnectionAuthority } from "./connection-authority.js";
import { readGitHubIdentity } from "./github-identity.js";
import type { OperatorSetup } from "./operator-setup.js";
import type { UserClientAuthority } from "./user-client-authorizations.js";
import { createWorkspaceInvitations } from "./workspace-invitations.js";

type GitHubSignIn =
  | { kind: "login" }
  | { kind: "consumer"; interactionId: string }
  | { kind: "operator"; id: string; purpose: OperatorProofPurpose }
  | { kind: "invitation"; invitationId: string };

export function createCollaborativeAuthentication(
  db: BetterSQLite3Database,
  key: Buffer,
  installationId: string,
  authorityEpoch: string,
  setup: OperatorSetup,
  persistence: ReturnType<typeof createCollaborativeAuthDatabase>,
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
  const invitations = createWorkspaceInvitations(db, persistence);
  const flow = new AsyncLocalStorage<{
    browser?: string | undefined;
    start?: GitHubSignIn;
    callbackContinuation?: string;
    invitationMatch?: NonNullable<
      Awaited<ReturnType<typeof invitations.match>>
    >;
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
    const invitationId = state?.serverContext?.workspaceInvitation;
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
    if (typeof invitationId === "string") {
      // Better Auth validates the signed browser state cookie before this hook.
      const match = await invitations.match(invitationId, identity);
      if (!match) {
        return null;
      }
      requestFlow.invitationMatch = match;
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
    // Returning Users keep their saved address. Invitation verification uses the current GitHub response above.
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
        const start = flow.getStore()?.start;
        if (path === "/sign-in/social") {
          if (start?.kind === "operator") {
            await addOAuthServerContext({ operatorSetup: start.id });
          }
          if (start?.kind === "invitation") {
            await addOAuthServerContext({
              workspaceInvitation: start.invitationId,
            });
          }
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const requestFlow = flow.getStore();
            const continuation = requestFlow?.callbackContinuation;
            const invitation = requestFlow?.invitationMatch;
            let valid: boolean;
            if (continuation) {
              valid =
                callbackSetup(requestFlow?.browser, continuation) !== null;
            } else if (invitation) {
              valid = invitations.allowsRegistration(invitation);
            } else {
              valid = setup.allowsPublicSignup();
            }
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
          after: async (session) => {
            const invitation = flow.getStore()?.invitationMatch;
            if (invitation) {
              await invitations.recordConsent(session.id, invitation);
            }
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

  async function browserSession(headers: Headers) {
    return headers.has("authorization") ? null : session(headers);
  }

  async function requireSession(headers: Headers) {
    const proof = await browserSession(headers);
    if (!proof) {
      throw new OperationError(
        "UNAUTHORIZED",
        "Sign in with GitHub to continue.",
      );
    }
    return proof;
  }

  async function clientSession(headers: Headers) {
    const proof = await browserSession(headers);
    if (!proof) {
      return null;
    }
    const personal = await persistence.serialize(() => {
      return githubPersonalWorkspace(db, proof.user.id);
    });
    if (!personal) {
      return null;
    }
    return {
      userId: proof.user.id,
      sessionId: proof.session.id,
      githubLogin: proof.user.name,
      personalId: personal.id,
    };
  }

  async function connectionAuthority(
    id: string,
    headers: Headers,
    expectedPersonalId?: string,
  ): Promise<WorkspaceConnectionAuthority> {
    const proof = await requireSession(headers);
    const parsed = workspaceIdSchema.safeParse({ id });
    if (!parsed.success) {
      throw new OperationError("WORKSPACE_UNAVAILABLE", "Workspace not found.");
    }
    const workspaceId = parsed.data.id;
    const userId = proof.user.id;
    const sessionId = proof.session.id;
    const memberId = await persistence.serialize(() => {
      return requireWorkspaceAccess(db, workspaceId, userId, "read");
    });
    return {
      workspaceId,
      userId,
      sessionId,
      epoch: authorityEpoch,
      assertWorkspace(access) {
        persistence.assertActiveSession(userId, sessionId);
        if (
          expectedPersonalId !== undefined &&
          findPersonalWorkspace(db, userId)?.id !== expectedPersonalId
        ) {
          throw new OperationError(
            "WORKSPACE_UNAVAILABLE",
            "Workspace not found.",
          );
        }
        const currentMemberId = requireWorkspaceAccess(
          db,
          workspaceId,
          userId,
          access,
        );
        if (currentMemberId !== memberId) {
          throw new OperationError(
            "WORKSPACE_UNAVAILABLE",
            "Your Workspace membership changed. Reopen the Workspace and try again.",
          );
        }
      },
    };
  }

  function workspaceOperations(headers: Headers) {
    return createCollaborativeWorkspaces(db, persistence, {
      async requireUser() {
        const proof = await requireSession(headers);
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
    members(id: string, headers: Headers, expectedPersonalId?: string) {
      return workspaceOperations(headers).members(id, expectedPersonalId);
    },
    removeMember(
      input: unknown,
      headers: Headers,
      expectedPersonalId?: string,
    ) {
      return workspaceOperations(headers).removeMember(
        input,
        expectedPersonalId,
      );
    },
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
    editShortcutPrefix(input: unknown, headers: Headers) {
      return workspaceOperations(headers).editShortcutPrefix(input);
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

  function startGithub(headers: Headers, start: GitHubSignIn) {
    let callback = "/workspaces";
    let error = "/login";
    if (start.kind === "operator") {
      callback = `/${start.purpose}/confirm`;
      error = `/${start.purpose}`;
    } else if (start.kind === "invitation") {
      callback = workspaceInvitationPath(start.invitationId);
      error = callback;
    } else if (start.kind === "consumer") {
      callback = consumerInteractionPath(start.interactionId);
      error = callback;
    }
    return flow.run({ start }, () => {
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
    clientSession,
    async clientAuthority(headers: Headers): Promise<UserClientAuthority> {
      const user = await clientSession(headers);
      if (!user) {
        throw new OperationError(
          "UNAUTHORIZED",
          "Sign in with GitHub to continue.",
        );
      }
      const { userId, personalId, sessionId } = user;
      return {
        userId,
        personalId,
        assert() {
          persistence.assertActiveSession(userId, sessionId);
          if (githubPersonalWorkspace(db, userId)?.id !== personalId) {
            throw new OperationError(
              "UNAUTHORIZED",
              "Sign in with GitHub to continue.",
            );
          }
        },
      };
    },
    currentWorkspace,
    workspaces,
    connectionAuthority,
    invitations: {
      issue(input: unknown, headers: Headers) {
        return invitations.issue(input, () => browserSession(headers));
      },
      inspect(input: unknown, headers: Headers) {
        return invitations.inspect(input, () => browserSession(headers));
      },
      accept(input: unknown, headers: Headers) {
        return invitations.accept(input, () => browserSession(headers));
      },
      async startSignIn(input: unknown, headers: Headers) {
        const invitationId = await invitations.begin(input);
        return startGithub(headers, { kind: "invitation", invitationId });
      },
    },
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
        kind: "operator",
        id: continuation.id,
        purpose,
      });
      return { response, browser: continuation.browser };
    },
    startLogin(headers: Headers) {
      return startGithub(headers, { kind: "login" });
    },
    startConsumerSignIn(headers: Headers, interactionId: string) {
      return startGithub(headers, { kind: "consumer", interactionId });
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
