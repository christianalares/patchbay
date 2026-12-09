import { skillLibraryInputSchema } from '@patchbay/contracts'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import type {} from '../request-context'
import { workspaceServices } from './connection-authority'
import { result } from './result'

export const library = createServerFn({ method: 'GET' })
  .validator(skillLibraryInputSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { identity, skills } = workspaceServices(context)
      const authority = await identity.clientAuthority(getRequest().headers)

      return skills.library(authority, data)
    })
  })
