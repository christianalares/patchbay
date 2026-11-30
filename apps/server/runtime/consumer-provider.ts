import { AsyncLocalStorage } from 'node:async_hooks'
import Provider, { errors, interactionPolicy } from 'oidc-provider'
import type { readConfiguration } from './configuration.js'
import { validBrowserOrigin } from './consumer-cors.js'
import type { ConsumerProtocolProfile, ConsumerProtocolService } from './consumer-profile.js'
import { consumerAuthMethods as authMethods, consumerScopes as scopes } from './consumer-profile.js'
import { consumerProtocolStore } from './consumer-protocol-store.js'

const day = 86400
export async function createConsumerProvider(
  service: ConsumerProtocolService,
  config: Awaited<ReturnType<typeof readConfiguration>>,
  profile: ConsumerProtocolProfile,
  cookieSuffix = '',
) {
  const issuer = `${config.origin}/oauth`
  const development = config.devConsumerOAuth && new URL(config.origin).protocol === 'http:'
  // oidc-provider TTL callbacks are synchronous. Cache only the expiry read
  // during this request. Every authorization decision still reads live storage.
  const requestExpiries = new AsyncLocalStorage<Map<string, number | undefined>>()
  const { keys, adapter, binding } = await consumerProtocolStore(
    service,
    issuer,
    profile,
    (id, expiresAt) => {
      requestExpiries.getStore()?.set(id, expiresAt)
    },
  )
  const policy = interactionPolicy.base()
  const loginPrompt = policy.get('login')
  const consentPrompt = policy.get('consent')

  if (!loginPrompt || !consentPrompt) {
    throw new Error('Missing library interaction policy')
  }

  loginPrompt.checks.add(
    new interactionPolicy.Check(
      profile.kind === 'group' ? 'group_proof' : 'user_proof',
      profile.kind === 'group'
        ? 'Group enrollment proof is required'
        : 'GitHub User proof is required',
      (ctx) => !ctx.oidc.result?.login,
    ),
  )
  consentPrompt.checks.add(
    new interactionPolicy.Check(
      'fresh_grant',
      'Explicit continuing-delegation consent is required',
      (ctx) => !ctx.oidc.result?.consent,
    ),
  )
  function remaining(grantId: string | undefined, maximum: number) {
    const expiresAt = grantId && requestExpiries.getStore()?.get(grantId)

    return expiresAt
      ? Math.max(0, Math.min(maximum, Math.floor((expiresAt - Date.now()) / 1000)))
      : 0
  }
  const provider = new Provider(issuer, {
    adapter,
    routes: {
      authorization: '/authorize',
      token: '/token',
      registration: '/register',
      revocation: '/revoke',
    },
    clientBasedCORS: (_ctx, origin, client) => {
      return (
        validBrowserOrigin(origin) &&
        (origin === config.origin ||
          (client.redirectUris ?? []).some((redirect) => new URL(redirect).origin === origin))
      )
    },
    clockTolerance: 0,
    scopes,
    responseTypes: ['code'],
    clientAuthMethods: [...authMethods],
    cookies: {
      keys: keys.cookies.map(service.cookieKey),
      names: {
        session: `pb_consumer_session${cookieSuffix}`,
        interaction: `pb_consumer_interaction${cookieSuffix}`,
        resume: `pb_consumer_resume${cookieSuffix}`,
      },
      short: { httpOnly: true, sameSite: 'lax', secure: !development },
      long: { httpOnly: true, sameSite: 'lax', secure: !development },
    },
    jwks: { keys: keys.keys },
    pkce: { required: () => true },
    features: {
      devInteractions: { enabled: false },
      userinfo: { enabled: false },
      rpInitiatedLogout: { enabled: false },
      registration: { enabled: true, issueRegistrationAccessToken: false },
      registrationManagement: { enabled: false },
      clientIdMetadataDocument: { enabled: false },
      requestObjects: { enabled: false },
      resourceIndicators: {
        enabled: true,
        getResourceServerInfo: async (ctx, resource) => {
          if (!profile.acceptsResource(resource)) {
            throw new errors.InvalidTarget(
              profile.kind === 'group'
                ? 'Use an available exact group MCP resource'
                : 'Use the canonical MCP resource',
            )
          }

          const grantId =
            ctx.oidc.entities.Grant?.jti ??
            ctx.oidc.entities.AuthorizationCode?.grantId ??
            ctx.oidc.entities.RefreshToken?.grantId

          if (grantId) {
            await binding(grantId)
          }

          return {
            scope: 'mcp',
            audience: resource,
            accessTokenFormat: 'opaque',
            accessTokenTTL: grantId ? remaining(grantId, 300) : 300,
          }
        },
      },
      revocation: {
        enabled: true,
        allowedPolicy: async (_ctx, client, token) => client.clientId === token.clientId,
      },
    },
    interactions: {
      policy,
      url: (_ctx, interaction) => `/oauth/interaction/${interaction.uid}`,
    },
    findAccount: async (_ctx, id) => {
      return (await profile.accountAvailable(id))
        ? { accountId: id, claims: async () => ({ sub: id }) }
        : undefined
    },
    loadExistingGrant: async (ctx) => {
      const id = ctx.oidc.result?.consent?.grantId

      return id && (await binding(id)) ? provider.Grant.find(id) : undefined
    },
    issueRefreshToken: async (_ctx, client, code) => {
      return (
        client.grantTypeAllowed('refresh_token') &&
        !!code.grantId &&
        !!(await binding(code.grantId))
      )
    },
    expiresWithSession: () => false,
    rotateRefreshToken: true,
    revokeGrantPolicy: () => true,
    ttl: {
      AccessToken: (_ctx, token) => remaining(token.grantId, 300),
      AuthorizationCode: (_ctx, token) => remaining(token.grantId, 60),
      RefreshToken: (_ctx, token) => remaining(token.grantId, 30 * day),
      Grant: 365 * day,
      Interaction: 600,
      Session: 7 * day,
    },
    renderError: async (ctx, out) => {
      ctx.type = 'application/json'
      ctx.body = {
        error: out.error,
        error_description:
          'The authorization request could not be completed. Check the client settings and start again.',
      }
    },
  })
  provider.use((_ctx, next) => requestExpiries.run(new Map(), next))
  provider.proxy = true
  provider.silent = true

  return provider
}
