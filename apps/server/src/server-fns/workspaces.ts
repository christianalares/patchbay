import {
  workspaceCreateSchema,
  workspaceIdSchema,
  workspaceMemberRemovalRequestSchema,
  workspaceMembersRequestSchema,
  workspaceRenameSchema,
  workspaceShortcutPrefixEditSchema,
} from '@patchbay/contracts'
import type { CollaborativeAuthentication, PostgresAuthentication } from '@patchbay/services'
import { OperationError } from '@patchbay/utils'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { assertCollaborativeMutation } from '../../runtime/collaborative-request'
import { result } from './result'

function workspaces<
  T extends CollaborativeAuthentication['workspaces'] | PostgresAuthentication['workspaces'],
>(auth: { workspaces: T } | null) {
  if (!auth) {
    throw new OperationError('WORKSPACE_UNAVAILABLE', 'Workspace not found.')
  }

  return auth.workspaces
}

export const list = createServerFn({ method: 'GET' }).handler(({ context }) => {
  return result(async () => {
    return workspaces(context.identity).list(getRequest().headers)
  })
})

export const inspect = createServerFn({ method: 'GET' })
  .validator(
    workspaceIdSchema.extend({
      personalId: workspaceIdSchema.shape.id.optional(),
    }),
  )
  .handler(({ context, data }) => {
    return result(async () => {
      return workspaces(context.identity).inspect(data, getRequest().headers, data.personalId)
    })
  })

export const create = createServerFn({ method: 'POST' })
  .validator(workspaceCreateSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const operations = workspaces(context.requireSqlite().collaborativeAuth)
      const { headers } = getRequest()
      assertCollaborativeMutation(headers, context.origin)

      return operations.create(data, headers)
    })
  })

export const rename = createServerFn({ method: 'POST' })
  .validator(workspaceRenameSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const operations = workspaces(context.requireSqlite().collaborativeAuth)
      const { headers } = getRequest()
      assertCollaborativeMutation(headers, context.origin)

      return operations.rename(data.id, data, headers)
    })
  })

export const editShortcutPrefix = createServerFn({ method: 'POST' })
  .validator(workspaceShortcutPrefixEditSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const operations = workspaces(context.requireSqlite().collaborativeAuth)
      const { headers } = getRequest()
      assertCollaborativeMutation(headers, context.origin)

      return operations.editShortcutPrefix(data, headers)
    })
  })

export const members = createServerFn({ method: 'GET' })
  .validator(workspaceMembersRequestSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      return workspaces(context.requireSqlite().collaborativeAuth).members(
        data.id,
        getRequest().headers,
        data.personalId,
      )
    })
  })

export const removeMember = createServerFn({ method: 'POST' })
  .validator(workspaceMemberRemovalRequestSchema)
  .handler(({ context, data }) => {
    return result(async () => {
      const { headers } = getRequest()
      assertCollaborativeMutation(headers, context.origin)

      return workspaces(context.requireSqlite().collaborativeAuth).removeMember(
        data,
        headers,
        data.personalId,
      )
    })
  })
