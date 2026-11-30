import { fileURLToPath } from 'node:url'
import { allowsCollaborativeOrigin, readServerConfiguration } from '@patchbay/services'
import { OperationError } from '@patchbay/utils'

export { readServerConfiguration as readConfiguration }

export function readDevelopmentConfiguration(args: string[], env: NodeJS.ProcessEnv) {
  const port = env.PATCHBAY_PORT ?? '3001'
  const mcpPort = env.PATCHBAY_MCP_PORT ?? '4000'
  const origin = env.PATCHBAY_ORIGIN ?? `http://localhost:${port}`
  const mcpOrigin = env.PATCHBAY_MCP_ORIGIN ?? `http://localhost:${mcpPort}`
  const dataDir =
    env.PATCHBAY_DEV_DATA_DIR ??
    fileURLToPath(new URL('../../../../.patchbay-dev', import.meta.url))
  const loopbackHttp =
    URL.parse(origin)?.protocol === 'http:' || URL.parse(mcpOrigin)?.protocol === 'http:'

  return readServerConfiguration(
    [
      '--data-dir',
      dataDir,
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
  if (config.publicIngress?.kind === 'access-group') {
    throw new OperationError(
      'CONFIG_INVALID',
      'The restricted Access Group ingress requires an Owner installation.',
    )
  }

  const clientId = env.PATCHBAY_GITHUB_CLIENT_ID
  const clientSecret = env.PATCHBAY_GITHUB_CLIENT_SECRET

  if (allowMissingGitHub && clientId === undefined && clientSecret === undefined) {
    return null
  }

  if (!clientId || !clientSecret || !/^\S+$/.test(clientId) || !/^\S+$/.test(clientSecret)) {
    throw new OperationError(
      'CONFIG_INVALID',
      'A collaborative installation requires PATCHBAY_GITHUB_CLIENT_ID and PATCHBAY_GITHUB_CLIENT_SECRET together.',
    )
  }

  const origin = new URL(config.origin)

  if (!config.originExplicit || !allowsCollaborativeOrigin(origin)) {
    throw new OperationError(
      'CONFIG_INVALID',
      'Configure the dashboard origin with --origin or PATCHBAY_ORIGIN. Use HTTPS or a loopback HTTP development address.',
    )
  }

  return { origin: origin.origin, clientId, clientSecret }
}
