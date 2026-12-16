import { SdkError, SdkErrorCode } from '@modelcontextprotocol/client'
import type { ConnectionSettings } from '@patchbay/contracts'
import { isOperationError, OperationError, tryCatch } from '@patchbay/utils'
import { prepareTools } from './tool-preparation.js'
import { createUpstreamClient } from './upstream-client.js'
import type { DiscoveryBudget } from './upstream-response.js'
import { createTargetFetch } from './upstream-target.js'

export async function discoverRemoteTools(
  settings: ConnectionSettings,
  secret: string | null,
  targetRevision: number,
  signal: AbortSignal,
  assertCurrent: () => void,
  discoveryBudget?: DiscoveryBudget,
  handoff?: (start: () => Promise<Response>) => Promise<Response>,
  allowedTools?: ReadonlySet<string>,
) {
  let outboundFailure: OperationError | undefined
  const boundedFetch = createTargetFetch(
    settings,
    signal,
    assertCurrent,
    handoff,
    undefined,
    discoveryBudget,
  )
  const { client, transport } = createUpstreamClient(settings, secret, async (...args) => {
    const [error, response] = await tryCatch(() => {
      return boundedFetch(...args)
    })

    if (error) {
      outboundFailure = isOperationError(error)
        ? error
        : new OperationError(
            'UPSTREAM_UNAVAILABLE',
            'Could not reach the upstream. Check DNS, TLS, network access and the saved endpoint.',
          )

      throw outboundFailure
    }

    return response
  })
  const options = {
    signal,
    timeout: 10_000,
    maxTotalTimeout: 10_000,
    resetTimeoutOnProgress: false,
  }
  const [error, tools] = await tryCatch(async () => {
    await client.connect(transport, options)
    const list: unknown[] = []
    let cursor: string | undefined
    const seen = new Set<string>()
    for (let page = 0; page < 32; page += 1) {
      // Public request avoids listTools' cache and synchronous x-mcp-header scan/logging.
      const result = await client.request(
        {
          method: 'tools/list',
          params: {
            ...(cursor === undefined
              ? {}
              : {
                  cursor,
                }),
          },
        },
        options,
      )
      list.push(...result.tools)

      if (list.length > 2_000) {
        throw invalid()
      }

      if (result.nextCursor === undefined) {
        return prepareTools(
          allowedTools
            ? list.filter((tool) => {
                return (
                  typeof tool === 'object' &&
                  tool !== null &&
                  'name' in tool &&
                  typeof tool.name === 'string' &&
                  allowedTools.has(tool.name)
                )
              })
            : list,
          targetRevision,
          signal,
          settings.credential.type === 'header'
            ? settings.credential.headerName
            : settings.credential.type === 'bearer'
              ? 'Authorization'
              : null,
        )
      }

      cursor = result.nextCursor

      if (seen.has(cursor)) {
        throw invalid()
      }

      seen.add(cursor)
    }

    throw invalid()
  })

  await client.close()

  if (error) {
    if (
      signal.aborted ||
      (error instanceof SdkError && error.code === SdkErrorCode.RequestTimeout)
    ) {
      throw new OperationError(
        'CALL_TIMEOUT',
        'Discovery timed out or was cancelled. Check the endpoint and retry explicitly.',
      )
    }

    if (outboundFailure) {
      throw outboundFailure
    }

    if (isOperationError(error)) {
      throw error
    }

    throw invalid()
  }

  return tools
}

function invalid() {
  return new OperationError(
    'UPSTREAM_INVALID_RESULT',
    'The upstream did not return a complete supported MCP tool inventory. Check the selected protocol revision and upstream configuration.',
  )
}
