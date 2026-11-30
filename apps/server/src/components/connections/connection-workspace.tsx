import { linkOptions } from '@tanstack/react-router'
import { createContext, useContext } from 'react'
import { z } from 'zod'
import type { ConnectionWorkspace } from '../../lib/connection-workspace'

export const connectionAppSearch = z.object({
  origin: z.string().max(128),
  provider: z.string().max(128),
  setup: z.string().max(128),
  method: z.enum(['oauth', 'browser']).optional(),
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
      return workspaceId
        ? linkOptions({
            to: '/workspaces/$workspaceId/connections',
            params: { workspaceId },
          })
        : linkOptions({ to: '/connections' })
    },
    add() {
      return workspaceId
        ? linkOptions({
            to: '/workspaces/$workspaceId/connections/new',
            params: { workspaceId },
          })
        : linkOptions({ to: '/connections/new' })
    },
    app(search: z.input<typeof connectionAppSearch>) {
      return workspaceId
        ? linkOptions({
            to: '/workspaces/$workspaceId/connections/new/app',
            params: { workspaceId },
            search,
          })
        : linkOptions({ to: '/connections/new/app', search })
    },
    mcp(advanced?: boolean) {
      const search = { advanced }

      return workspaceId
        ? linkOptions({
            to: '/workspaces/$workspaceId/connections/new/mcp',
            params: { workspaceId },
            search,
          })
        : linkOptions({ to: '/connections/new/mcp', search })
    },
    details(connectionId: string) {
      return workspaceId
        ? linkOptions({
            to: '/workspaces/$workspaceId/connections/$connectionId',
            params: { workspaceId, connectionId },
          })
        : linkOptions({
            to: '/connections/$connectionId',
            params: { connectionId },
          })
    },
    authentication(connectionId: string, search: z.input<typeof connectionAuthSearch> = {}) {
      return workspaceId
        ? linkOptions({
            to: '/workspaces/$workspaceId/connections/$connectionId/authentication',
            params: { workspaceId, connectionId },
            search,
          })
        : linkOptions({
            to: '/connections/$connectionId/authentication',
            params: { connectionId },
            search,
          })
    },
  }
}
