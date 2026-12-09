import type {
  dashboardSkillDeleteSchema,
  dashboardSkillSetStatusSchema,
  skillLocalSyncPrefixInputSchema,
} from '@patchbay/contracts'
import { type MutationFunctionContext, mutationOptions } from '@tanstack/react-query'
import { RequestResultError, unwrapRequestResult } from '../lib/request-result'
import { queryOptions } from '../queries'
import { serverFns } from '../server-fns'

function refreshLibrary(
  _data: unknown,
  error: Error | null,
  { personalId }: { personalId: string },
  _result: unknown,
  { client }: MutationFunctionContext,
) {
  if (!error || (error instanceof RequestResultError && error.code === 'SKILL_REVISION_CHANGED')) {
    return client.invalidateQueries({ queryKey: queryOptions.skills.libraryKey(personalId) })
  }
}

export function setStatus() {
  return mutationOptions({
    mutationFn: async (input: typeof dashboardSkillSetStatusSchema._input) => {
      const result = await serverFns.skills.setStatus({
        data: input,
        headers: { 'X-Patchbay-Request': '1' },
      })

      return unwrapRequestResult(result)
    },
    onSettled: refreshLibrary,
  })
}

export function deleteSkill() {
  return mutationOptions({
    mutationFn: async (input: typeof dashboardSkillDeleteSchema._input) => {
      const result = await serverFns.skills.deleteSkill({
        data: input,
        headers: { 'X-Patchbay-Request': '1' },
      })

      return unwrapRequestResult(result)
    },
    onSettled: refreshLibrary,
  })
}

export function setLocalSyncPrefix() {
  return mutationOptions({
    mutationFn: async (input: typeof skillLocalSyncPrefixInputSchema._input) => {
      const result = await serverFns.skills.setLocalSyncPrefix({
        data: input,
        headers: { 'X-Patchbay-Request': '1' },
      })

      return unwrapRequestResult(result)
    },
    onSuccess: (_saved, { personalId }, _result, context) => {
      return context.client.invalidateQueries({
        queryKey: queryOptions.skills.libraryKey(personalId),
      })
    },
  })
}
