import type { SkillStatus } from '@patchbay/contracts'
import { queryOptions } from '@tanstack/react-query'
import { unwrapRequestResult } from '../lib/request-result'
import { serverFns } from '../server-fns'

export function libraryKey(personalId: string) {
  return ['skills', personalId] as const
}

export function library(personalId: string, skillId?: string, status: SkillStatus = 'enabled') {
  return queryOptions({
    queryKey: [...libraryKey(personalId), skillId, status],
    meta: { protected: true },
    retry: false,
    queryFn: async ({ signal }) => {
      const result = await serverFns.skills.library({
        data: { personalId, skillId, status },
        signal,
      })

      return unwrapRequestResult(result)
    },
  })
}
