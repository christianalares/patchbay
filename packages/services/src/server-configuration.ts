import { isIP } from 'node:net'
import { parseArgs } from 'node:util'
import { upstreamOAuthProtocolValueSchema } from '@patchbay/contracts'
import { OperationError, tryCatch } from '@patchbay/utils'
import {
  googleWorkspaceDefinitions,
  googleWorkspaceWriteSetupId,
} from './provider-definitions/google-workspace.js'
import { readStorageConfiguration } from './storage-configuration.js'

export const defaultServerPort = 7331

export function readGoogleOAuthClient(env: NodeJS.ProcessEnv) {
  const { PATCHBAY_GOOGLE_CLIENT_ID, PATCHBAY_GOOGLE_CLIENT_SECRET } = env
  if (
    PATCHBAY_GOOGLE_CLIENT_ID === undefined &&
    PATCHBAY_GOOGLE_CLIENT_SECRET === undefined &&
    env.PATCHBAY_GOOGLE_PROVIDERS === undefined &&
    env.PATCHBAY_GOOGLE_WRITE_PROVIDERS === undefined
  ) {
    return undefined
  }

  const clientId = upstreamOAuthProtocolValueSchema.safeParse(PATCHBAY_GOOGLE_CLIENT_ID)
  const clientSecret = upstreamOAuthProtocolValueSchema.safeParse(PATCHBAY_GOOGLE_CLIENT_SECRET)
  if (!clientId.success || !clientSecret.success) {
    throw new OperationError(
      'CONFIG_INVALID',
      'Set PATCHBAY_GOOGLE_CLIENT_ID and PATCHBAY_GOOGLE_CLIENT_SECRET together for the deployment Google app.',
    )
  }

  const providers: ReadonlySet<string> = new Set(
    (env.PATCHBAY_GOOGLE_PROVIDERS ?? 'calendar').split(',').map((provider) => provider.trim()),
  )
  const supported = googleWorkspaceDefinitions.map(({ providerId }) => providerId)
  if ([...providers].some((provider) => !supported.includes(provider))) {
    throw new OperationError(
      'CONFIG_INVALID',
      `Set PATCHBAY_GOOGLE_PROVIDERS to a comma-separated selection from ${supported.join(', ')}.`,
    )
  }

  const writeProviders: ReadonlySet<string> = new Set(
    env.PATCHBAY_GOOGLE_WRITE_PROVIDERS?.trim()
      ? env.PATCHBAY_GOOGLE_WRITE_PROVIDERS.split(',').map((provider) => provider.trim())
      : [],
  )
  const writable = googleWorkspaceDefinitions.filter(({ providerId, setups }) => {
    return providers.has(providerId) && setups.some(({ id }) => id === googleWorkspaceWriteSetupId)
  })
  if ([...writeProviders].some((id) => !writable.some(({ providerId }) => providerId === id))) {
    throw new OperationError(
      'CONFIG_INVALID',
      'Set PATCHBAY_GOOGLE_WRITE_PROVIDERS to enabled Google Providers that support writes.',
    )
  }

  return { clientId: clientId.data, clientSecret: clientSecret.data, providers, writeProviders }
}

export type GoogleOAuthClient = NonNullable<ReturnType<typeof readGoogleOAuthClient>>
export type ManagedGoogleProviders = Pick<GoogleOAuthClient, 'providers' | 'writeProviders'>

export function readSlackClientId(env: NodeJS.ProcessEnv) {
  const parsed = upstreamOAuthProtocolValueSchema.optional().safeParse(env.PATCHBAY_SLACK_CLIENT_ID)

  if (!parsed.success) {
    throw new OperationError(
      'CONFIG_INVALID',
      'Set PATCHBAY_SLACK_CLIENT_ID to a valid Slack Client ID.',
    )
  }

  return parsed.data
}

export function allowsCollaborativeOrigin(origin: URL) {
  return (
    origin.protocol === 'https:' ||
    (origin.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname))
  )
}

function sharesHost(first: URL, second: URL) {
  return (
    first.host === new URL(`${first.protocol}//${second.host}`).host ||
    second.host === new URL(`${second.protocol}//${first.host}`).host
  )
}

function loopbackHost(host: string) {
  return ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)
}

function isHttpOrigin(origin: URL) {
  return (
    ['http:', 'https:'].includes(origin.protocol) &&
    !origin.username &&
    !origin.password &&
    origin.pathname === '/' &&
    !origin.search &&
    !origin.hash
  )
}

function portNumber(value: string | undefined) {
  const port = Number(value)

  return /^\d+$/.test(value ?? '') && port >= 1 && port <= 65535 ? port : undefined
}

function validHost(host: string) {
  const labels = host.endsWith('.') ? host.slice(0, -1) : host

  return (
    isIP(host) !== 0 ||
    (host.length <= 253 &&
      labels.split('.').every((label) => {
        return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)
      }))
  )
}

export async function readServerConfiguration(args: string[], env: NodeJS.ProcessEnv) {
  const [error, parsed] = await tryCatch(() => {
    return parseArgs({
      args,
      options: {
        'dev-consumer-oauth': { type: 'boolean' },
        port: { type: 'string' },
        host: { type: 'string' },
        origin: { type: 'string' },
        'mcp-origin': { type: 'string' },
        'mcp-port': { type: 'string' },
        'public-origin': { type: 'string' },
        'public-bot': { type: 'string' },
        'public-port': { type: 'string' },
        'activity-trusted-proxies': { type: 'string' },
      },
    })
  })

  if (error) {
    throw new OperationError(
      'CONFIG_INVALID',
      'Invalid serve options. Run patchbay serve --help for supported options.',
    )
  }

  if (
    ['public-bot', 'public-origin', 'public-port'].some((flag) => {
      return Object.hasOwn(parsed.values, flag)
    })
  ) {
    throw new OperationError(
      'CONFIG_INVALID',
      'The Bot-only listener has been retired. Remove --public-bot, --public-origin and --public-port from its serve or service configuration, remove its proxy mapping, and use the collaborative OAuth endpoint for Clients.',
    )
  }

  const rawPort = parsed.values.port ?? env.PATCHBAY_PORT ?? String(defaultServerPort)
  const port = portNumber(rawPort)

  if (port === undefined) {
    throw new OperationError(
      'CONFIG_INVALID',
      'Port must be an integer from 1 to 65535. Set --port or PATCHBAY_PORT.',
    )
  }

  const host = parsed.values.host ?? env.PATCHBAY_HOST ?? '127.0.0.1'
  const explicitOrigin = parsed.values.origin ?? env.PATCHBAY_ORIGIN
  const readinessHost = env.PATCHBAY_READINESS_HOST?.toLowerCase()

  if (!validHost(host)) {
    throw new OperationError(
      'CONFIG_INVALID',
      'Set --host or PATCHBAY_HOST to a valid IP address or hostname.',
    )
  }

  if (readinessHost !== undefined && (!validHost(readinessHost) || readinessHost.includes(':'))) {
    throw new OperationError(
      'CONFIG_INVALID',
      'Set PATCHBAY_READINESS_HOST to a hostname without a port.',
    )
  }

  const rawActivityProxies =
    parsed.values['activity-trusted-proxies'] ?? env.PATCHBAY_ACTIVITY_TRUSTED_PROXIES
  const activityTrustedProxies =
    rawActivityProxies?.split(',').map((address) => address.trim()) ?? []

  if (
    activityTrustedProxies.length > 32 ||
    activityTrustedProxies.some((address) => !isIP(address) || address.includes('%'))
  ) {
    throw new OperationError(
      'CONFIG_INVALID',
      'Set --activity-trusted-proxies or PATCHBAY_ACTIVITY_TRUSTED_PROXIES to a comma-separated list of at most 32 proxy IP addresses.',
    )
  }

  const [originError, parsedOrigin] = await tryCatch(
    () => new URL(explicitOrigin ?? `http://localhost:${port}`),
  )

  if (originError || !isHttpOrigin(parsedOrigin)) {
    throw new OperationError(
      'CONFIG_INVALID',
      'Set --origin or PATCHBAY_ORIGIN to an HTTP(S) origin without credentials, path, query, or fragment.',
    )
  }

  const devConsumerOAuth = parsed.values['dev-consumer-oauth'] ?? false

  if (devConsumerOAuth && (!loopbackHost(host) || !loopbackHost(parsedOrigin.hostname))) {
    throw new OperationError(
      'CONFIG_INVALID',
      'OAuth development flags require both a literal loopback listening address and advertised host.',
    )
  }

  let humanMcp: { origin: string; port: number } | undefined
  const rawMcpPort = parsed.values['mcp-port'] ?? env.PATCHBAY_MCP_PORT
  const rawMcpOrigin = parsed.values['mcp-origin'] ?? env.PATCHBAY_MCP_ORIGIN
  if (rawMcpPort !== undefined || rawMcpOrigin !== undefined) {
    const mcpPort = portNumber(rawMcpPort)
    const mcpOrigin = rawMcpOrigin && URL.parse(rawMcpOrigin)

    if (
      !mcpOrigin ||
      !isHttpOrigin(mcpOrigin) ||
      !allowsCollaborativeOrigin(mcpOrigin) ||
      !allowsCollaborativeOrigin(parsedOrigin) ||
      mcpOrigin.port === '0' ||
      sharesHost(parsedOrigin, mcpOrigin) ||
      mcpPort === undefined ||
      mcpPort === port
    ) {
      throw new OperationError(
        'CONFIG_INVALID',
        'Set --mcp-port and --mcp-origin (or PATCHBAY_MCP_PORT and PATCHBAY_MCP_ORIGIN) to a distinct local port and a distinct advertised Host at an HTTPS or loopback HTTP origin.',
      )
    }

    if (
      (devConsumerOAuth && !loopbackHost(mcpOrigin.hostname)) ||
      (!devConsumerOAuth && (mcpOrigin.protocol === 'http:' || parsedOrigin.protocol === 'http:'))
    ) {
      throw new OperationError(
        'CONFIG_INVALID',
        'Split human MCP OAuth requires HTTPS or explicit loopback development on both origins.',
      )
    }

    humanMcp = { origin: mcpOrigin.origin, port: mcpPort }
  }

  return {
    storage: readStorageConfiguration(env),
    activityTrustedProxies,
    humanMcp,
    devConsumerOAuth,
    port,
    host,
    readinessHost,
    origin: parsedOrigin.origin,
    originExplicit: explicitOrigin !== undefined,
  }
}
