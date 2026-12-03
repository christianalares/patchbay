import { isIP } from 'node:net'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import {
  accessGroupIdSchema,
  botIdSchema,
  upstreamOAuthProtocolValueSchema,
} from '@patchbay/contracts'
import { OperationError, tryCatch } from '@patchbay/utils'
import { readStorageConfiguration } from './storage-configuration.js'

export const defaultServerPort = 7331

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

type PublicIngress = { origin: string; port: number } & (
  | { kind: 'access-group'; accessGroupId: string }
  | { kind: 'bot'; botId: string }
)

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

export async function readServerConfiguration(
  args: string[],
  env: NodeJS.ProcessEnv,
  { humanMcp: allowHumanMcp = false } = {},
) {
  const [error, parsed] = await tryCatch(() => {
    return parseArgs({
      args,
      tokens: true,
      options: {
        'data-dir': { type: 'string' },
        'slackcli-file': { type: 'string' },
        'dev-upstream-oauth': { type: 'boolean' },
        'dev-catalog': { type: 'boolean' },
        'dev-consumer-oauth': { type: 'boolean' },
        port: { type: 'string' },
        host: { type: 'string' },
        origin: { type: 'string' },
        'mcp-origin': { type: 'string' },
        'mcp-port': { type: 'string' },
        'public-origin': { type: 'string' },
        'public-access-group': { type: 'string' },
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

  const dataDir = parsed.values['data-dir'] ?? env.PATCHBAY_DATA_DIR ?? join(homedir(), '.patchbay')

  if (!dataDir.trim() || dataDir.includes('\0')) {
    throw new OperationError(
      'CONFIG_INVALID',
      'Set --data-dir or PATCHBAY_DATA_DIR to a non-empty directory path.',
    )
  }

  const slackCliWorkspaceFile =
    parsed.values['slackcli-file'] ?? join(homedir(), '.config', 'slackcli', 'workspaces.json')

  if (!slackCliWorkspaceFile.trim() || slackCliWorkspaceFile.includes('\0')) {
    throw new OperationError('CONFIG_INVALID', 'Set --slackcli-file to a non-empty file path.')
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

  const devUpstreamOAuth = parsed.values['dev-upstream-oauth'] ?? false
  const devConsumerOAuth = parsed.values['dev-consumer-oauth'] ?? false

  if (
    (devConsumerOAuth || devUpstreamOAuth) &&
    (!loopbackHost(host) || !loopbackHost(parsedOrigin.hostname))
  ) {
    throw new OperationError(
      'CONFIG_INVALID',
      'OAuth development flags require both a literal loopback listening address and advertised host.',
    )
  }

  let humanMcp: { origin: string; port: number } | undefined
  const rawMcpPort = allowHumanMcp
    ? (parsed.values['mcp-port'] ?? env.PATCHBAY_MCP_PORT)
    : undefined
  const rawMcpOrigin = allowHumanMcp
    ? (parsed.values['mcp-origin'] ?? env.PATCHBAY_MCP_ORIGIN)
    : undefined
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

  const devCatalog = parsed.values['dev-catalog'] ?? false

  if (
    devCatalog &&
    (!['127.0.0.1', '::1'].includes(host) ||
      !['127.0.0.1', '[::1]'].includes(parsedOrigin.hostname))
  ) {
    throw new OperationError(
      'CONFIG_INVALID',
      'Catalog development mode requires a literal loopback listener and origin.',
    )
  }

  let publicIngress: PublicIngress | undefined
  const groupId = parsed.values['public-access-group']
  const botId = parsed.values['public-bot']
  const publicOptions = [
    parsed.values['public-origin'],
    parsed.values['public-port'],
    groupId,
    botId,
  ]
  if (publicOptions.some((value) => value !== undefined)) {
    const rawOrigin = parsed.values['public-origin'] ?? ''
    const group = accessGroupIdSchema.safeParse({ id: groupId })
    const bot = botIdSchema.safeParse({ botId })
    const publicPort = portNumber(parsed.values['public-port'])

    if (
      (groupId === undefined) === (botId === undefined) ||
      (!group.success && !bot.success) ||
      !URL.canParse(rawOrigin) ||
      publicPort === undefined ||
      publicPort === port ||
      publicPort === humanMcp?.port
    ) {
      throw new OperationError(
        'CONFIG_INVALID',
        'Public ingress requires --public-origin, a distinct valid --public-port, and exactly one valid --public-access-group or --public-bot.',
      )
    }

    const publicOrigin = new URL(rawOrigin)

    if (
      !isHttpOrigin(publicOrigin) ||
      publicOrigin.protocol !== 'https:' ||
      publicOrigin.origin === parsedOrigin.origin ||
      (humanMcp && sharesHost(publicOrigin, new URL(humanMcp.origin)))
    ) {
      throw new OperationError(
        'CONFIG_INVALID',
        'The public origin must be a distinct HTTPS origin without credentials, path, query or fragment.',
      )
    }

    const address = { origin: publicOrigin.origin, port: publicPort }
    if (bot.success) {
      const hostAsSeenByPrivateListener = new URL(`${parsedOrigin.protocol}//${publicOrigin.host}`)
        .host

      if (
        rawOrigin !== publicOrigin.origin ||
        publicOrigin.port === '0' ||
        !validHost(publicOrigin.hostname.replace(/^\[|\]$/g, '')) ||
        hostAsSeenByPrivateListener === parsedOrigin.host
      ) {
        throw new OperationError(
          'CONFIG_INVALID',
          'The public Bot origin must be a canonical HTTPS origin with a Host distinct from the private origin.',
        )
      }

      const flags = parsed.tokens.filter(
        (token) => token.kind === 'option' && token.name.startsWith('public-'),
      )

      if (flags.length !== 3) {
        throw new OperationError('CONFIG_INVALID', 'Supply each public Bot ingress option once.')
      }

      publicIngress = { ...address, kind: 'bot', botId: bot.data.botId }
    } else if (group.success) {
      publicIngress = {
        ...address,
        kind: 'access-group',
        accessGroupId: group.data.id,
      }
    }
  }

  return {
    storage: readStorageConfiguration(env),
    activityTrustedProxies,
    humanMcp,
    publicIngress,
    slackCliWorkspaceFile: resolve(slackCliWorkspaceFile),
    devCatalog,
    devConsumerOAuth,
    devUpstreamOAuth,
    port,
    host,
    readinessHost,
    origin: parsedOrigin.origin,
    originExplicit: explicitOrigin !== undefined,
    dataDir: resolve(dataDir),
  }
}
