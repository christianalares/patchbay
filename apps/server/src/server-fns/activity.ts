import { OperationError } from '@patchbay/utils'
import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { connectionWorkspaceSchema } from '../lib/connection-workspace'
import { workspaceConnectionAuthority, workspaceServices } from './connection-authority'
import { result } from './result'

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
      const services = workspaceServices(context)
      const authority = await workspaceConnectionAuthority(context, services.identity, data)
      return services.recentActivity.list(authority, manage)
    })
  })
