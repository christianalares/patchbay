import { activityListSchema } from '@patchbay/contracts'
import { OperationError } from '@patchbay/utils'
import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { connectionWorkspaceSchema } from '../lib/connection-workspace'
import { connectionAuthority, workspaceConnectionAuthority } from './connection-authority'
import { result } from './result'

export const list = createServerFn({ method: 'GET' })
  .validator(activityListSchema)
  .handler(({ context, data }) => {
    setResponseHeader('Cache-Control', 'no-store')

    return result(async () => {
      const authority = await context.requireSqlite().ownerAuth.authorize(getRequest().headers)

      return context.requireSqlite().installation.activity.list(authority, data)
    })
  })

export const recent = createServerFn({ method: 'GET' })
  .validator(connectionWorkspaceSchema)
  .handler(({ context, data }) => {
    setResponseHeader('Cache-Control', 'no-store')
    return result(async () => {
      const workspace = await context.identity?.workspaces.inspect(
        { id: data.workspaceId },
        getRequest().headers,
        data.personalId,
      )
      if (!workspace) {
        throw new OperationError('WORKSPACE_UNAVAILABLE', 'Workspace not found.')
      }
      const manage = workspace.kind === 'personal' || workspace.role !== 'member'
      if (context.workspaceServices) {
        const authority = await workspaceConnectionAuthority(
          context,
          context.workspaceServices.identity,
          data,
        )
        return context.workspaceServices.recentActivity.list(authority, manage)
      }
      const authority = await connectionAuthority(context, data)
      if (!('workspaceId' in authority)) {
        throw new OperationError('WORKSPACE_UNAVAILABLE', 'Workspace not found.')
      }
      return context.requireSqlite().installation.tools.recentActivity.list(authority, manage)
    })
  })
