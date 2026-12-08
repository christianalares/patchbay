import { AsyncLocalStorage } from 'node:async_hooks'
import { hkdfSync, randomUUID } from 'node:crypto'
import {
  accountInvitationSchema,
  consumerInteractionPath,
  invitationManagementActionSchema,
  invitationManagementScopeSchema,
  invitationPath,
  type OperatorProofPurpose,
  operatorConfirmationSchema,
  personalWorkspaceSchema,
  workspaceInvitationIdSchema,
} from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import {
  type BetterAuthOptions,
  betterAuth,
  type DBAdapter,
  type OAuth2Tokens,
  type OAuthAccountKeyContext,
} from 'better-auth'
import {
  APIError,
  addOAuthServerContext,
  createAuthMiddleware,
  getOAuthState,
} from 'better-auth/api'
import { parseCookies } from 'better-auth/cookies'
import { organization } from 'better-auth/plugins/organization'
import { github } from 'better-auth/social-providers'
import type { createAccountInvitations } from './account-invitations.js'
import { readGitHubIdentity } from './github-identity.js'
import type { OperatorSetup } from './postgres-operator-setup.js'
import { type createWorkspaceInvitations, invitationUnavailable } from './workspace-invitations.js'

export type GitHubAuthenticationConfig = {
  origin: string
  clientId: string
  clientSecret: string
  appOwnerGitHubId?: string
  signupsEnabled?: boolean
}

type GitHubSignIn =
  | { kind: 'login' }
  | { kind: 'consumer'; interactionId: string }
  | { kind: 'operator'; id: string; purpose: OperatorProofPurpose }
  | { kind: 'account-invitation'; invitationId: string }
  | { kind: 'invitation'; invitationId: string; workspaceId: string }

type IdentityPersistence = {
  adapter: (options: BetterAuthOptions) => DBAdapter
  serialize<T>(operation: () => T | Promise<T>): Promise<T>
  transaction<T>(operation: () => Promise<T>): Promise<T>
  registeredGitHubUser(
    accountId: string,
  ): Promise<{ userId: string; email: string; emailVerified: boolean } | undefined>
  createPersonalWorkspace(id: string, userId: string): void | Promise<void>
  personalWorkspace(userId: string): Promise<{ id: string } | undefined>
}

export function createGitHubAuthentication(
  key: Buffer,
  installationId: string,
  authorityEpoch: string,
  setup: OperatorSetup,
  persistence: IdentityPersistence,
  config: GitHubAuthenticationConfig,
  {
    invitations,
    accountInvitations,
  }: {
    invitations: ReturnType<typeof createWorkspaceInvitations>
    accountInvitations: ReturnType<typeof createAccountInvitations>
  },
) {
  const { origin, clientId, clientSecret, signupsEnabled } = config
  const secureCookies = new URL(origin).protocol === 'https:'
  const setupCookieName = secureCookies
    ? '__Host-patchbay-operator-setup'
    : 'patchbay-operator-setup'
  const secret = Buffer.from(
    hkdfSync(
      'sha256',
      key,
      Buffer.from(`${installationId}\0${authorityEpoch}`),
      'patchbay-collaborative-auth-v1',
      32,
    ),
  ).toString('base64url')
  const flow = new AsyncLocalStorage<{
    browser?: string | undefined
    start?: GitHubSignIn
    githubAccountId?: string
    accountInvitationId?: string
    callbackContinuation?: string
    joinWorkspaceOnSignup?: boolean
    invitationMatch?: NonNullable<
      Awaited<ReturnType<ReturnType<typeof createWorkspaceInvitations>['match']>>
    >
  }>()

  function newWorkspaceUrl(workspaceId: string) {
    return `${origin}/workspaces/${workspaceId}`
  }

  function callbackSetup(browser: string | undefined, continuation: unknown) {
    return signupsEnabled === undefined && typeof continuation === 'string'
      ? setup.validContinuation(browser, continuation)
      : null
  }

  function setupBrowser(headers: Headers) {
    return parseCookies(headers.get('cookie') ?? '').get(setupCookieName)
  }

  async function getUserInfo(tokens: OAuth2Tokens) {
    const requestFlow = flow.getStore()
    const state = await getOAuthState()
    const continuation = state?.serverContext?.operatorSetup
    const invitationId = state?.serverContext?.workspaceInvitation
    const accountInvitationId = state?.serverContext?.accountInvitation

    if (!requestFlow || !tokens.accessToken) {
      return null
    }

    if (continuation !== undefined) {
      const checked = await callbackSetup(requestFlow.browser, continuation)

      if (!checked) {
        return null
      }

      requestFlow.callbackContinuation = checked
    }

    const identity = await readGitHubIdentity(tokens.accessToken)

    if (!identity) {
      return null
    }

    requestFlow.githubAccountId = identity.id
    if (typeof invitationId === 'string') {
      // Better Auth validates the signed browser state cookie before this hook.
      const match = await invitations.match(invitationId, identity)

      if (!match) {
        return null
      }

      requestFlow.invitationMatch = match
      // Older pending sign-ins offered verification followed by a separate acceptance.
      requestFlow.joinWorkspaceOnSignup = state?.newUserURL === newWorkspaceUrl(match.workspaceId)
    }

    const registered = await persistence.registeredGitHubUser(identity.id)
    if (typeof accountInvitationId === 'string') {
      const invitation = await persistence.transaction(() =>
        accountInvitations.active(accountInvitationId),
      )
      if (
        !invitation ||
        (!registered &&
          (!identity.verifiedPrimary ||
            (invitation.email && invitation.email !== identity.verifiedPrimary)))
      ) {
        return null
      }
      requestFlow.accountInvitationId = accountInvitationId
    }

    // Returning Users keep their saved address. Invitation verification uses the current GitHub response above.
    const email = registered?.email ?? identity.verifiedPrimary

    if (!email) {
      return null
    }

    return {
      user: {
        name: identity.login,
        email,
        emailVerified: registered?.emailVerified ?? identity.verifiedPrimary !== undefined,
      },
      data: { id: identity.id },
    }
  }

  const provider = {
    ...github({ clientId, clientSecret, overrideUserInfoOnSignIn: true }),
    accountSubject({ profile }: OAuthAccountKeyContext<{ id: string }>) {
      return profile.id
    },
    getUserInfo,
  }
  const auth = betterAuth({
    appName: 'Patchbay',
    baseURL: origin,
    basePath: '/api/auth',
    secret,
    trustedOrigins: [origin],
    database: persistence.adapter,
    plugins: [
      organization({ creatorRole: 'owner' }),
      {
        id: 'patchbay-github-identity',
        init(context) {
          return {
            context: {
              socialProviders: [...context.socialProviders, provider],
            },
          }
        },
      },
    ],
    account: {
      accountLinking: { enabled: false, disableImplicitLinking: true },
      updateAccountOnSignIn: false,
      storeStateStrategy: 'database',
      storeAccountCookie: false,
    },
    session: {
      expiresIn: 604800,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
      additionalFields: {
        setupContinuationId: { type: 'string', required: false, input: false },
      },
    },
    advanced: {
      cookiePrefix: 'patchbay-identity',
      useSecureCookies: secureCookies,
      trustedProxyHeaders: false,
      ipAddress: { disableIpTracking: true },
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', path: '/' },
    },
    logger: { disabled: true },
    telemetry: { enabled: false },
    onAPIError: { errorURL: `${origin}/login` },
    hooks: {
      before: createAuthMiddleware(async ({ path }) => {
        const start = flow.getStore()?.start
        if (path === '/sign-in/social') {
          if (start?.kind === 'operator') {
            await addOAuthServerContext({ operatorSetup: start.id })
          }
          if (start?.kind === 'account-invitation') {
            await addOAuthServerContext({ accountInvitation: start.invitationId })
          }
          if (start?.kind === 'invitation') {
            await addOAuthServerContext({
              workspaceInvitation: start.invitationId,
            })
          }
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, context) => {
            const requestFlow = flow.getStore()
            const continuation = requestFlow?.callbackContinuation
            const workspaceInvitation = requestFlow?.invitationMatch
            if (!context || !requestFlow || !user.emailVerified) {
              throw new APIError('FORBIDDEN', { code: 'SIGNUP_CLOSED' })
            }

            // Redemption shares the transaction that creates the User and their Personal Workspace.
            if (requestFlow.accountInvitationId) {
              if (await accountInvitations.redeem(requestFlow.accountInvitationId)) {
                return
              }
              throw new APIError('FORBIDDEN', { code: 'SIGNUP_CLOSED' })
            }

            if (continuation && (await callbackSetup(requestFlow.browser, continuation))) {
              return
            }
            if (
              workspaceInvitation &&
              (await invitations.allowsRegistration(workspaceInvitation))
            ) {
              return
            }
            if (!continuation && !workspaceInvitation) {
              const hostedOwner =
                signupsEnabled !== undefined &&
                config.appOwnerGitHubId !== undefined &&
                requestFlow.githubAccountId === config.appOwnerGitHubId
              if (hostedOwner || (signupsEnabled ?? (await setup.allowsPublicSignup()))) {
                return
              }
            }
            throw new APIError('FORBIDDEN', { code: 'SIGNUP_CLOSED' })
          },
        },
      },
      account: {
        create: {
          before: async (account) => {
            // This hook runs in the same adapter transaction as OAuth registration.
            await persistence.createPersonalWorkspace(randomUUID(), account.userId)

            const requestFlow = flow.getStore()
            if (requestFlow?.joinWorkspaceOnSignup && requestFlow.invitationMatch) {
              await invitations.joinOnSignup(account.userId, requestFlow.invitationMatch)
            }

            return {
              data: {
                accessToken: null,
                refreshToken: null,
                idToken: null,
                accessTokenExpiresAt: null,
                refreshTokenExpiresAt: null,
              },
            }
          },
        },
      },
      session: {
        create: {
          before: async () => {
            const requestFlow = flow.getStore()
            if (!requestFlow) {
              return false
            }

            const continuation = requestFlow.callbackContinuation
            if (continuation) {
              const checked = await callbackSetup(requestFlow.browser, continuation)
              if (!checked) {
                return false
              }
            }

            return { data: { setupContinuationId: continuation ?? null } }
          },
          after: async (session) => {
            const invitation = flow.getStore()?.invitationMatch
            if (invitation) {
              await invitations.recordConsent(session.id, invitation)
            }
          },
        },
      },
    },
  })

  function session(headers: Headers) {
    return auth.api.getSession({
      headers: authHeaders(headers),
      query: { disableCookieCache: true, disableRefresh: true },
    })
  }

  async function browserSession(headers: Headers) {
    return headers.has('authorization') ? null : session(headers)
  }

  async function requireSession(headers: Headers) {
    const proof = await browserSession(headers)

    if (!proof) {
      throw new OperationError('UNAUTHORIZED', 'Sign in with GitHub to continue.')
    }

    return proof
  }

  async function canInviteAccounts(userId: string) {
    if (!config.appOwnerGitHubId) {
      return false
    }

    const owner = await persistence.registeredGitHubUser(config.appOwnerGitHubId)
    return owner?.userId === userId
  }

  async function currentWorkspace(headers: Headers) {
    const proof = await session(headers)

    if (!proof) {
      return null
    }

    const personal = await persistence.personalWorkspace(proof.user.id)

    if (!personal) {
      return null
    }

    const operator =
      signupsEnabled === undefined ? await persistence.serialize(setup.currentOperator) : null

    return personalWorkspaceSchema.parse({
      id: personal.id,
      email: proof.user.email,
      githubLogin: proof.user.name,
      installationOperator: operator?.userId === proof.user.id,
      canInviteAccounts: await canInviteAccounts(proof.user.id),
    })
  }

  function startGithub(headers: Headers, start: GitHubSignIn) {
    let callback = '/connections'
    let error = '/login'
    if (start.kind === 'operator') {
      callback = `/${start.purpose}/confirm`
      error = `/${start.purpose}`
    } else if (start.kind === 'account-invitation') {
      error = invitationPath(start.invitationId)
    } else if (start.kind === 'invitation') {
      callback = invitationPath(start.invitationId)
      error = callback
    } else if (start.kind === 'consumer') {
      callback = consumerInteractionPath(start.interactionId)
      error = callback
    }

    return flow.run({ start }, () => {
      return auth.api.signInSocial({
        headers: authHeaders(headers),
        body: {
          provider: 'github',
          callbackURL: `${origin}${callback}`,
          ...(start.kind === 'invitation' && {
            newUserCallbackURL: newWorkspaceUrl(start.workspaceId),
          }),
          errorCallbackURL: `${origin}${error}`,
          disableRedirect: true,
        },
        asResponse: true,
      })
    })
  }

  async function requireAppOwner(headers: Headers, expectedPersonalId?: string) {
    const proof = await requireSession(headers)
    if (!(await canInviteAccounts(proof.user.id))) {
      throw new OperationError('FORBIDDEN', 'Only the app owner can manage account invitations.')
    }
    if (
      expectedPersonalId &&
      (await persistence.personalWorkspace(proof.user.id))?.id !== expectedPersonalId
    ) {
      throw new OperationError(
        'WORKSPACE_SESSION_CHANGED',
        'Your GitHub session changed. Reopen Profile.',
      )
    }
  }

  const identity = {
    signupsEnabled,
    setupCookieName,
    publicSignupAllowed() {
      return signupsEnabled ?? persistence.serialize(setup.allowsPublicSignup)
    },
    currentWorkspace,
    async inspectInvitation(input: unknown, headers: Headers) {
      const parsed = workspaceInvitationIdSchema.safeParse(input)
      if (!parsed.success) {
        return null
      }
      const account = await persistence.transaction(() =>
        accountInvitations.active(parsed.data.invitationId),
      )
      if (account) {
        return { kind: 'account' as const, emailRestricted: !!account.email, recipient: null }
      }

      const workspace = await invitations.inspect(input, () => browserSession(headers))
      return workspace && { kind: 'workspace' as const, ...workspace }
    },
    async startInvitationSignIn(input: unknown, headers: Headers) {
      const parsed = workspaceInvitationIdSchema.safeParse(input)
      if (!parsed.success) {
        throw invitationUnavailable()
      }
      const { invitationId } = parsed.data
      const account = await persistence.transaction(() => accountInvitations.active(invitationId))
      if (account) {
        return startGithub(headers, { kind: 'account-invitation', invitationId })
      }

      const target = await invitations.begin(input)
      return startGithub(headers, { kind: 'invitation', ...target })
    },
    issueAccountInvitation(input: unknown, headers: Headers, expectedPersonalId?: string) {
      return persistence.transaction(async () => {
        await requireAppOwner(headers, expectedPersonalId)
        const parsed = accountInvitationSchema.safeParse(input)
        if (!parsed.success) {
          throw new OperationError(
            'INPUT_INVALID',
            'Enter a valid recipient email or leave it blank.',
          )
        }

        return accountInvitations.issue(parsed.data.email)
      })
    },
    listAccountInvitations(input: unknown, headers: Headers) {
      const scope = invitationManagementScopeSchema.parse(input)
      return persistence.transaction(async () => {
        await requireAppOwner(headers, scope.personalId)
        return accountInvitations.list()
      })
    },
    manageAccountInvitation(input: unknown, headers: Headers) {
      const { scope, invitationId, action } = invitationManagementActionSchema.parse(input)
      return persistence.transaction(async () => {
        await requireAppOwner(headers, scope.personalId)
        if (!(await accountInvitations.manage(invitationId, action))) {
          throw invitationUnavailable()
        }
        return { updated: true }
      })
    },
    configurePublicSignup(input: unknown, headers: Headers) {
      return persistence.transaction(async () => {
        const proof = headers.has('authorization') ? null : await session(headers)

        if (!proof) {
          throw new OperationError('UNAUTHORIZED', 'Sign in with GitHub to continue.')
        }

        const operator = await setup.currentOperator()
        if (operator?.userId !== proof.user.id) {
          throw new OperationError(
            'FORBIDDEN',
            'Only the Installation Operator can change public signup.',
          )
        }

        return setup.configurePublicSignup(input)
      })
    },
    async readConfirmation(purpose: OperatorProofPurpose, headers: Headers) {
      if (signupsEnabled !== undefined) {
        return null
      }

      const proof = await session(headers)

      if (!proof) {
        return null
      }

      const githubAccountId = await persistence.serialize(() =>
        setup.pendingAccount(purpose, setupBrowser(headers), proof.session.id, proof.user.id),
      )

      return githubAccountId
        ? operatorConfirmationSchema.parse({
            email: proof.user.email,
            githubLogin: proof.user.name,
            githubAccountId,
          })
        : null
    },
    async confirm(purpose: OperatorProofPurpose, input: unknown, headers: Headers) {
      const proof = await session(headers)

      if (!proof) {
        throw new OperationError('UNAUTHORIZED', 'Sign in with GitHub to continue.')
      }

      await persistence.serialize(() => {
        return setup.confirm(purpose, input, setupBrowser(headers), proof.session.id, proof.user.id)
      })
    },
    async startOperatorProof(
      purpose: OperatorProofPurpose,
      input: unknown,
      headers: Headers,
      peer: string,
    ) {
      const continuation = await persistence.serialize(() => {
        return setup.begin(purpose, input, peer)
      })
      const response = await startGithub(headers, {
        kind: 'operator',
        id: continuation.id,
        purpose,
      })

      return { response, browser: continuation.browser }
    },
    startLogin(headers: Headers) {
      return startGithub(headers, { kind: 'login' })
    },
    startConsumerSignIn(headers: Headers, interactionId: string) {
      return startGithub(headers, { kind: 'consumer', interactionId })
    },
    callback(request: Request) {
      const incoming = new URL(request.url)
      const callback = new Request(`${origin}/api/auth/callback/github${incoming.search}`, {
        headers: authHeaders(request.headers),
      })
      const browser = setupBrowser(request.headers)

      return flow.run({ browser }, () => auth.handler(callback))
    },
    logout(headers: Headers) {
      return auth.api.signOut({
        headers: authHeaders(headers),
        asResponse: true,
      })
    },
  }

  return { identity, auth, browserSession, requireSession }
}

export type GitHubAuthentication = ReturnType<typeof createGitHubAuthentication>['identity']

export function authHeaders(headers: Headers) {
  const sanitized = new Headers()
  for (const name of ['cookie', 'origin', 'user-agent']) {
    const value = headers.get(name)
    if (value !== null) {
      sanitized.set(name, value)
    }
  }

  return sanitized
}
