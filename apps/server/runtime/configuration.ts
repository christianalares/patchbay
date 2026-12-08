import { allowsCollaborativeOrigin, readServerConfiguration } from '@patchbay/services'
import { OperationError } from '@patchbay/utils'

export function readConfiguration(args: string[], env: NodeJS.ProcessEnv) {
  return readServerConfiguration(args, env)
}

export function readDevelopmentConfiguration(args: string[], env: NodeJS.ProcessEnv) {
  const port = env.PATCHBAY_PORT ?? '3006'
  const mcpPort = env.PATCHBAY_MCP_PORT ?? '4005'
  const origin = env.PATCHBAY_ORIGIN ?? `http://localhost:${port}`
  const mcpOrigin = env.PATCHBAY_MCP_ORIGIN ?? `http://localhost:${mcpPort}`
  const loopbackHttp =
    URL.parse(origin)?.protocol === 'http:' || URL.parse(mcpOrigin)?.protocol === 'http:'

  return readConfiguration(
    [
      '--origin',
      origin,
      '--port',
      port,
      '--mcp-origin',
      mcpOrigin,
      '--mcp-port',
      mcpPort,
      ...(loopbackHttp ? ['--dev-consumer-oauth'] : []),
      ...args,
    ],
    env,
  )
}

export function readCollaborativeConfiguration(
  config: Awaited<ReturnType<typeof readServerConfiguration>>,
  env: NodeJS.ProcessEnv,
  allowMissingGitHub = false,
) {
  const clientId = env.GITHUB_CLIENT_ID
  const clientSecret = env.GITHUB_CLIENT_SECRET

  const appOwnerGitHubId = env.PATCHBAY_APP_OWNER_GITHUB_ID
  if (
    appOwnerGitHubId !== undefined &&
    (!/^[1-9][0-9]{0,15}$/.test(appOwnerGitHubId) ||
      !Number.isSafeInteger(Number(appOwnerGitHubId)))
  ) {
    throw new OperationError(
      'CONFIG_INVALID',
      'Set PATCHBAY_APP_OWNER_GITHUB_ID to a numeric GitHub account ID.',
    )
  }

  const signups = env.ALLOW_SIGNUP ?? env.SIGNUPS_ENABLED
  if (signups !== undefined && signups !== 'true' && signups !== 'false') {
    throw new OperationError(
      'CONFIG_INVALID',
      'Set ALLOW_SIGNUP (formerly SIGNUPS_ENABLED) to true or false.',
    )
  }
  if (env.SIGNUPS_ENABLED !== undefined && env.SIGNUPS_ENABLED !== signups) {
    throw new OperationError(
      'CONFIG_INVALID',
      'ALLOW_SIGNUP and SIGNUPS_ENABLED must agree when both are set.',
    )
  }

  if (
    signups === undefined &&
    allowMissingGitHub &&
    clientId === undefined &&
    clientSecret === undefined
  ) {
    return null
  }

  if (!clientId || !clientSecret || !/^\S+$/.test(clientId) || !/^\S+$/.test(clientSecret)) {
    throw githubConfigurationRequired()
  }

  const origin = new URL(config.origin)

  if (!config.originExplicit || !allowsCollaborativeOrigin(origin)) {
    throw new OperationError(
      'CONFIG_INVALID',
      'Configure the dashboard origin with --origin or PATCHBAY_ORIGIN. Use HTTPS or a loopback HTTP development address.',
    )
  }

  return {
    origin: origin.origin,
    clientId,
    clientSecret,
    ...(appOwnerGitHubId && { appOwnerGitHubId }),
    ...(signups !== undefined && { signupsEnabled: signups === 'true' }),
  }
}

export function githubConfigurationRequired() {
  return new OperationError(
    'CONFIG_INVALID',
    'A collaborative installation requires GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET together.',
  )
}
