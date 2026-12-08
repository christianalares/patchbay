import { linkOptions } from '@tanstack/react-router'
import { createContext, useContext } from 'react'
import { z } from 'zod'
import type { ConnectionWorkspace } from '../../lib/connection-workspace'

export const connectionAppSearch = z.object({
  origin: z.string().max(128),
  provider: z.string().max(128),
  setup: z.string().max(128),
  method: z.enum(['oauth', 'browser', 'token']).optional(),
})

export const connectionAuthSearch = z.object({
  upstreamAttempt: z.uuid().optional(),
  startFailed: z.boolean().optional(),
})

type Destination = ConnectionWorkspace & {
  name: string
  kind: 'personal' | 'shared'
  manage: boolean
  providerIntegrations: boolean
  toolClassification: boolean
}

export const ConnectionWorkspaceContext = createContext<Destination | undefined>(undefined)

export function useConnectionWorkspace() {
  const destination = useContext(ConnectionWorkspaceContext)

  return (
    destination && {
      workspaceId: destination.workspaceId,
      personalId: destination.personalId,
    }
  )
}

export function ConnectionDestination() {
  const destination = useContext(ConnectionWorkspaceContext)

  return (
    destination && (
      <p className="text-sm font-medium text-muted-foreground">
        Destination: {destination.name}
        {destination.kind === 'shared' && ' (Shared Workspace)'}
      </p>
    )
  )
}

export function useConnectionRoutes(explicitWorkspaceId?: string) {
  const destination = useContext(ConnectionWorkspaceContext)
  const workspaceId = explicitWorkspaceId ?? destination?.workspaceId

  return {
    list() {
      return linkOptions({ to: '/connections', search: { workspace: workspaceId } })
    },
    add() {
      return linkOptions({ to: '/connections/new', search: { workspace: workspaceId } })
    },
    app(search: z.input<typeof connectionAppSearch>) {
      return workspaceId
        ? linkOptions({
            to: '/workspaces/$workspaceId/connections/new/app',
            params: { workspaceId },
            search,
          })
        : this.add()
    },
    mcp(advanced?: boolean) {
      const search = { advanced }

      return workspaceId
        ? linkOptions({
            to: '/workspaces/$workspaceId/connections/new/mcp',
            params: { workspaceId },
            search,
          })
        : this.add()
    },
    details(connectionId: string) {
      return workspaceId
        ? linkOptions({
            to: '/workspaces/$workspaceId/connections/$connectionId',
            params: { workspaceId, connectionId },
          })
        : this.add()
    },
    authentication(connectionId: string, search: z.input<typeof connectionAuthSearch> = {}) {
      return workspaceId
        ? linkOptions({
            to: '/workspaces/$workspaceId/connections/$connectionId/authentication',
            params: { workspaceId, connectionId },
            search,
          })
        : this.add()
    },
  }
}
