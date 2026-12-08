import type {
  connectionEditSchema,
  connectionProbeSchema,
  connectionRemoveSchema,
  connectionSettingsSchema,
  restoreWorkspaceConnectionReviewSchema,
} from '@patchbay/contracts'
import { mutationOptions } from '@tanstack/react-query'
import type { ConnectionWorkspace } from '../lib/connection-workspace'
import { unwrapRequestResult } from '../lib/request-result'
import { serverFns } from '../server-fns'
import { connectionMutations } from './connection-lifecycle'

const requestHeaders = {
  'X-Patchbay-Request': '1',
}
async function connectionResult<T>(
  request: () => Promise<Parameters<typeof unwrapRequestResult<T>>[0]>,
) {
  const result = await request()

  return unwrapRequestResult(result)
}

export function create(scope?: ConnectionWorkspace) {
  return mutationOptions({
    ...connectionMutations(scope),
    mutationFn: (input: typeof connectionSettingsSchema._input) => {
      return connectionResult(() => {
        return serverFns.connections.create({
          data: { scope, input },
          headers: requestHeaders,
        })
      })
    },
  })
}

export function edit(scope?: ConnectionWorkspace) {
  return mutationOptions({
    ...connectionMutations(scope),
    mutationFn: (input: typeof connectionEditSchema._input) => {
      return connectionResult(() => {
        return serverFns.connections.edit({
          data: { scope, input },
          headers: requestHeaders,
        })
      })
    },
  })
}
export function confirmRestoreReview(scope: ConnectionWorkspace) {
  return mutationOptions({
    ...connectionMutations(scope),
    mutationFn: (input: typeof restoreWorkspaceConnectionReviewSchema._input) => {
      return connectionResult(() => {
        return serverFns.connections.confirmRestoreReview({
          data: { scope, input },
          headers: requestHeaders,
        })
      })
    },
  })
}

export function probe(scope?: ConnectionWorkspace) {
  return mutationOptions({
    ...connectionMutations(scope),
    mutationFn: (input: typeof connectionProbeSchema._input) => {
      return connectionResult(() => {
        return serverFns.connections.probe({
          data: { scope, input },
          headers: requestHeaders,
        })
      })
    },
  })
}

export function remove(scope?: ConnectionWorkspace) {
  return mutationOptions({
    ...connectionMutations(scope),
    mutationFn: (input: typeof connectionRemoveSchema._input) => {
      return connectionResult(() => {
        return serverFns.connections.remove({
          data: { scope, input },
          headers: requestHeaders,
        })
      })
    },
  })
}
