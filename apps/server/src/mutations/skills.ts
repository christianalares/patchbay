import type { dashboardSkillSetStatusSchema } from '@patchbay/contracts'
import { mutationOptions } from '@tanstack/react-query'
import { RequestResultError, unwrapRequestResult } from '../lib/request-result'
import { queryOptions } from '../queries'
import { serverFns } from '../server-fns'

export function setStatus() {
  return mutationOptions({
    mutationFn: async (input: typeof dashboardSkillSetStatusSchema._input) => {
      const result = await serverFns.skills.setStatus({
        data: input,
        headers: { 'X-Patchbay-Request': '1' },
      })

      return unwrapRequestResult(result)
    },
    onSuccess: (_data, { personalId }, _result, context) => {
      return context.client.invalidateQueries({
        queryKey: queryOptions.skills.libraryKey(personalId),
      })
    },
    onError: (error, { personalId }, _result, context) => {
      if (error instanceof RequestResultError && error.code === 'SKILL_REVISION_CHANGED') {
        return context.client.invalidateQueries({
          queryKey: queryOptions.skills.libraryKey(personalId),
        })
      }
    },
  })
}
