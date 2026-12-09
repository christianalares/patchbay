import { queryOptions } from '@tanstack/react-query'
import { unwrapRequestResult } from '../lib/request-result'
import { serverFns } from '../server-fns'

export function library(personalId: string, skillId?: string) {
  return queryOptions({
    queryKey: ['skills', personalId, skillId],
    meta: { protected: true },
    retry: false,
    queryFn: async ({ signal }) =>
      unwrapRequestResult(
        await serverFns.skills.library({ data: { personalId, skillId }, signal }),
      ),
  })
}
