import type { bundledOAuthCreateSchema, bundledOpenapiCreateSchema } from '@patchbay/contracts'
import { mutationOptions } from '@tanstack/react-query'
import type { ConnectionWorkspace } from '../lib/connection-workspace'
import { unwrapRequestResult } from '../lib/request-result'
import { serverFns } from '../server-fns'

import { connectionMutations } from './connection-lifecycle'

const headers = { 'X-Patchbay-Request': '1' }
export function createBundledOpenapi(scope?: ConnectionWorkspace) {
  return mutationOptions({
    ...connectionMutations(scope),
    mutationFn: async (input: typeof bundledOpenapiCreateSchema._input) => {
      const result = await serverFns.catalog.createBundledOpenapi({
        headers,
        data: { scope, input },
      })

      return unwrapRequestResult(result)
    },
  })
}
export function createBundledOAuth(scope?: ConnectionWorkspace) {
  return mutationOptions({
    ...connectionMutations(scope),
    mutationFn: async (input: typeof bundledOAuthCreateSchema._input) => {
      const result = await serverFns.catalog.createBundledOAuth({
        headers,
        data: { scope, input },
      })

      return unwrapRequestResult(result)
    },
  })
}
