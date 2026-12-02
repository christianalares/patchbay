import {
  type bundledOAuthCreateSchema,
  type bundledOpenapiCreateSchema,
  type catalogCreateSchema,
  type catalogCreateWriteSchema,
  type catalogForkSchema,
  type catalogGuidanceSchema,
  type catalogLocalWithdrawSchema,
  type catalogLocalWriteSchema,
  type catalogSourcePreviewSchema,
  type catalogSourceWriteSchema,
  catalogUpdateApplyReceiptSchema,
  type catalogUpdateApplySchema,
  type catalogUpdateCancelSchema,
  catalogUpdatePrepareReceiptSchema,
  type catalogUpdatePrepareSchema,
  type catalogUpdatePreviewSchema,
  failureSchema,
} from '@patchbay/contracts'
import { tryCatch } from '@patchbay/utils'
import { mutationOptions } from '@tanstack/react-query'
import { z } from 'zod'
import { type ConnectionWorkspace, workspaceConnectionMeta } from '../lib/connection-workspace'
import { authError, OwnerRequestError, unwrapOwnerResult } from '../lib/owner-client'
import { queryOptions } from '../queries'
import { serverFns } from '../server-fns'

import { connectionMutations } from './connection-lifecycle'

const headers = { 'X-Patchbay-Request': '1' }
const defaults = {
  onSuccess: async (
    _data: unknown,
    _input: unknown,
    _result: unknown,
    context: { client: import('@tanstack/react-query').QueryClient },
  ) => {
    await Promise.all([
      context.client.invalidateQueries(queryOptions.catalog.browse()),
      context.client.invalidateQueries(queryOptions.backup.status()),
      context.client.invalidateQueries(queryOptions.connections.list()),
    ])
  },
}
export function refresh() {
  return mutationOptions({
    ...defaults,
    mutationFn: async () => {
      const result = await serverFns.catalog.refresh({ headers })

      return unwrapOwnerResult(result)
    },
  })
}
export function sourcePreview() {
  return mutationOptions({
    ...defaults,
    mutationFn: async (input: typeof catalogSourcePreviewSchema._input) => {
      const result = await serverFns.catalog.sourcePreview({
        headers,
        data: input,
      })

      return unwrapOwnerResult(result)
    },
  })
}
export function configure() {
  return mutationOptions({
    ...defaults,
    mutationFn: async (input: typeof catalogSourceWriteSchema._input) => {
      const result = await serverFns.catalog.configure({
        headers,
        data: input,
      })

      return unwrapOwnerResult(result)
    },
  })
}
export function createPreview(scope?: ConnectionWorkspace) {
  return mutationOptions({
    ...(scope ? connectionMutations(scope) : defaults),
    mutationFn: async (input: typeof catalogCreateSchema._input) => {
      const result = await serverFns.catalog.createPreview({
        headers,
        data: { scope, input },
      })

      return unwrapOwnerResult(result)
    },
  })
}
export function guidance(scope?: ConnectionWorkspace) {
  return mutationOptions({
    meta: workspaceConnectionMeta(scope),
    mutationFn: async (input: typeof catalogGuidanceSchema._input) => {
      const result = await serverFns.catalog.guidance({
        headers,
        data: { scope, input },
      })

      return unwrapOwnerResult(result)
    },
  })
}
export function create(scope?: ConnectionWorkspace) {
  return mutationOptions({
    ...(scope ? connectionMutations(scope) : defaults),
    mutationFn: async (input: typeof catalogCreateWriteSchema._input) => {
      const result = await serverFns.catalog.create({
        headers,
        data: { scope, input },
      })

      return unwrapOwnerResult(result)
    },
  })
}
export function createBundledOpenapi(scope?: ConnectionWorkspace) {
  return mutationOptions({
    ...connectionMutations(scope),
    mutationFn: async (input: typeof bundledOpenapiCreateSchema._input) => {
      const result = await serverFns.catalog.createBundledOpenapi({
        headers,
        data: { scope, input },
      })

      return unwrapOwnerResult(result)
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

      return unwrapOwnerResult(result)
    },
  })
}
export function fork() {
  return mutationOptions({
    ...defaults,
    mutationFn: async (input: typeof catalogForkSchema._input) => {
      const result = await serverFns.catalog.fork({ headers, data: input })

      return unwrapOwnerResult(result)
    },
  })
}
export function withdraw() {
  return mutationOptions({
    ...defaults,
    mutationFn: async (input: typeof catalogLocalWithdrawSchema._input) => {
      const result = await serverFns.catalog.withdraw({ headers, data: input })

      return unwrapOwnerResult(result)
    },
  })
}
export function importLocal() {
  return mutationOptions({
    ...defaults,
    mutationFn: async (input: typeof catalogLocalWriteSchema._input) => {
      const query = input.providerId
        ? `?providerId=${encodeURIComponent(input.providerId)}&revision=${input.revision}`
        : ''
      const response = await fetch(`/api/management/v1/catalog/local/import${query}`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: input.document,
        signal: AbortSignal.timeout(35_000),
      })

      if (!response.ok) {
        const [error, body] = await tryCatch(() => response.json())
        const parsed = failureSchema.safeParse(body)

        if (!error && parsed.success) {
          throw authError(parsed.data.error)
        }

        throw new OwnerRequestError(
          'CATALOG_INCOMPATIBLE',
          'Definition import failed. Check strict JSON, the supported setup profile and current revision. Your input is retained.',
        )
      }

      return { imported: true }
    },
  })
}

async function updateRequest<T>(operation: string, input: unknown, schema: z.ZodType<T>) {
  const response = await fetch(`/api/management/v1/catalog/update/${operation}`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const [error, body] = await tryCatch((): Promise<unknown> => response.json())

  if (error || !response.ok) {
    const failure = failureSchema.safeParse(body)

    if (failure.success) {
      throw authError(failure.data.error)
    }

    throw new OwnerRequestError(
      'CONNECTION_UPDATE_CONFLICT',
      "The update could not be confirmed. Inspect the Connection's applied revision/digest before retrying. Your input is retained.",
    )
  }

  return schema.parse(body)
}
export function updatePreview() {
  return mutationOptions({
    mutationFn: async (input: typeof catalogUpdatePreviewSchema._input) => {
      const response = await serverFns.catalog.updatePreview({
        headers,
        data: input,
      })

      return unwrapOwnerResult(response)
    },
  })
}
export function updatePrepare() {
  return mutationOptions({
    mutationFn: (input: typeof catalogUpdatePrepareSchema._input) => {
      return updateRequest('prepare', input, catalogUpdatePrepareReceiptSchema)
    },
  })
}
export function updateApply() {
  return mutationOptions({
    ...defaults,
    mutationFn: (input: typeof catalogUpdateApplySchema._input) => {
      return updateRequest('apply', input, catalogUpdateApplyReceiptSchema)
    },
  })
}
export function updateCancel() {
  return mutationOptions({
    mutationFn: (input: typeof catalogUpdateCancelSchema._input) => {
      return updateRequest('cancel', input, z.strictObject({ cancelled: z.literal(true) }))
    },
  })
}
