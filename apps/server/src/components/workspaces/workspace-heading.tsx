import { workspaceRoleLabels } from '@patchbay/contracts'
import { Link } from '@tanstack/react-router'
import type { QueryOutput } from '../../queries'
import { PageHeader, PageTitle } from '../page'
import { Badge } from '../ui/badge'

export function WorkspaceHeading({
  workspace,
}: {
  workspace: QueryOutput['workspaces']['inspect']
}) {
  const showBots =
    workspace.capabilities.bots && (workspace.kind === 'personal' || workspace.role !== 'member')

  return (
    <PageHeader>
      <p id="workspace-kind" className="text-sm text-muted-foreground">
        {workspace.kind === 'personal' ? 'Personal' : 'Shared'}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <PageTitle aria-describedby="workspace-kind" focusOnMount={false}>
          {workspace.name}
        </PageTitle>
        {workspace.kind === 'shared' && (
          <Badge variant="secondary">{workspaceRoleLabels[workspace.role]}</Badge>
        )}
      </div>
      <nav
        aria-label="Workspace resources"
        className="flex flex-wrap gap-3 text-sm font-medium underline underline-offset-4"
      >
        <Link to="/connections" search={{ workspace: workspace.id }}>
          Connections
        </Link>
        {showBots && (
          <Link to="/clients" search={{ tab: 'bots', workspace: workspace.id }}>
            Bots
          </Link>
        )}
      </nav>
    </PageHeader>
  )
}
