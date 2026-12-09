import { queryOptions } from '@tanstack/react-query'
import { unwrapRequestResult } from '../lib/request-result'
import { serverFns } from '../server-fns'

export function libraryKey(personalId: string) {
  return ['skills', personalId] as const
}

export function library(personalId: string, skillId?: string) {
  return queryOptions({
    queryKey: [...libraryKey(personalId), skillId],
    meta: { protected: true },
    retry: false,
    queryFn: async ({ signal }) => {
      const result = await serverFns.skills.library({
        data: { personalId, skillId },
        signal,
      })

      return unwrapRequestResult(result)
    },
  })
}
