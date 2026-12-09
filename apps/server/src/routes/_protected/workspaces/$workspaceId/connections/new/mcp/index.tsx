import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { ConnectionMcpSetup } from '../../../../../../../components/connections/connection-editor'
import { ConnectionsBreadcrumbs } from '../../../../../../../components/connections/connections-breadcrumbs'

export const Route = createFileRoute('/_protected/workspaces/$workspaceId/connections/new/mcp/')({
  staticData: { headerBreadcrumbs: McpSetupBreadcrumbs },
  validateSearch: z.object({ advanced: z.boolean().optional() }),
  component: Screen,
})

function McpSetupBreadcrumbs() {
  const { workspaceId } = Route.useParams()

  return <ConnectionsBreadcrumbs current="Add MCP server" workspaceId={workspaceId} />
}

function Screen() {
  const { advanced } = Route.useSearch()

  return <ConnectionMcpSetup advanced={advanced ?? false} />
}
