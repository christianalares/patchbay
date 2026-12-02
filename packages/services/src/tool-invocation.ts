import { SdkError, SdkErrorCode, type Tool } from '@modelcontextprotocol/client'
import type { ConnectionSettings } from '@patchbay/contracts'
import { isOperationError, OperationError, tryCatch } from '@patchbay/utils'
import { validateToolValue } from './tool-preparation.js'
import { projectToolResult } from './tool-result.js'
import { createUpstreamClient } from './upstream-client.js'
import { createTargetFetch } from './upstream-target.js'

export async function invokeRemoteTool(
  settings: ConnectionSettings,
  secret: string | null,
  definition: Tool,
  args: Record<string, unknown>,
  signal: AbortSignal,
  deadline: number,
  discoveryDeadline: number,
  assertPrepared: () => void,
  handoff: (start: () => Promise<Response>) => Promise<Response>,
  handshake?: (start: () => Promise<Response>) => Promise<Response>,
) {
  const preparation = new AbortController()
  const preparationTimeout = () => {
    return new OperationError(
      'CALL_TIMEOUT',
      'Upstream discovery exceeded its ten-second budget. Retry explicitly.',
    )
  }
  const discoveryTimer = setTimeout(
    () => preparation.abort(preparationTimeout()),
    Math.max(1, discoveryDeadline - Date.now()),
  )
  let preparing = true
  const assertBeforeNative = () => {
    assertPrepared()

    if (preparing && Date.now() >= discoveryDeadline) {
      throw preparationTimeout()
    }
  }
  let failure: Error | undefined
  const expectedName = definition.name
  const expectedArguments = JSON.stringify(args)
  let used = false
  let dispatched = false
  const startHandshake = (start: () => Promise<Response>) =>
    handshake ? handshake(start) : start()
  const boundedFetch = createTargetFetch(
    settings,
    AbortSignal.any([signal, preparation.signal]),
    assertBeforeNative,
    (start, init) => {
      if (init?.method !== 'POST' && !used) {
        return startHandshake(start)
      }

      if (typeof init?.body !== 'string') {
        throw new OperationError('UPSTREAM_INVALID_RESULT', 'Unsupported upstream request.')
      }

      const body = JSON.parse(init.body)

      if (body.method === 'tools/call') {
        if (
          init?.method !== 'POST' ||
          used ||
          body.params.name !== expectedName ||
          JSON.stringify(body.params.arguments) !== expectedArguments
        ) {
          throw new OperationError(
            'UPSTREAM_INVALID_RESULT',
            'Unsupported repeated or mismatched invocation.',
          )
        }

        used = true

        return handoff(() => {
          dispatched = true

          return start()
        })
      }

      if (used) {
        throw new OperationError('UPSTREAM_INVALID_RESULT', 'Unsupported upstream continuation.')
      }

      return startHandshake(start)
    },
  )
  const { client, transport } = createUpstreamClient(settings, secret, async (...fetchArgs) => {
    const [error, response] = await tryCatch(() => {
      return boundedFetch(...fetchArgs)
    })

    if (error) {
      failure = error

      throw error
    }

    return response
  })
  try {
    const remaining = Math.max(1, deadline - Date.now())
    const options = {
      signal,
      timeout: remaining,
      maxTotalTimeout: remaining,
      resetTimeoutOnProgress: false,
    }
    const [error, result] = await tryCatch(async () => {
      const discoveryRemaining = Math.max(1, discoveryDeadline - Date.now())
      await client.connect(transport, {
        ...options,
        timeout: discoveryRemaining,
        maxTotalTimeout: discoveryRemaining,
      })
      preparing = false
      clearTimeout(discoveryTimer)
      const { outputSchema: _outputSchema, ...sdkDefinition } = definition

      return client.callTool(
        { name: definition.name, arguments: args },
        {
          ...options,
          timeout: Math.max(1, deadline - Date.now()),
          maxTotalTimeout: Math.max(1, deadline - Date.now()),
          toolDefinition: sdkDefinition,
        },
      )
    })

    if (
      error &&
      (preparation.signal.aborted ||
        (error instanceof SdkError && error.code === SdkErrorCode.RequestTimeout))
    ) {
      throw preparing
        ? preparationTimeout()
        : new OperationError(
            'CALL_TIMEOUT',
            'The tool call exceeded its total time budget. Inspect provider state before retrying.',
          )
    }

    if (error) {
      throw failure
        ? isOperationError(failure)
          ? failure
          : new OperationError(
              'UPSTREAM_UNAVAILABLE',
              'The upstream connection was interrupted. Inspect provider state before retrying.',
            )
        : new OperationError(
            'UPSTREAM_INVALID_RESULT',
            'The upstream could not return a supported complete tool result. Inspect provider state before retrying.',
          )
    }

    if (result.resultType === 'input_required') {
      throw new OperationError(
        'UPSTREAM_INVALID_RESULT',
        'The upstream requires an unsupported interaction.',
      )
    }

    if (!result.isError) {
      await validateToolValue(definition, result.structuredContent, true, signal)
    }

    return projectToolResult(result)
  } catch (error) {
    // Attach dispatch uncertainty while preserving the safe service failure.
    const safe = isOperationError(error)
      ? error
      : new OperationError(
          'UPSTREAM_INVALID_RESULT',
          'The upstream could not return a supported result. Inspect provider state before retrying.',
        )

    throw Object.assign(safe, { mayHaveExecuted: dispatched })
  } finally {
    clearTimeout(discoveryTimer)
    await client.close()
  }
}
