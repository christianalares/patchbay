import { workspaceRoleLabels } from '@patchbay/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { type QueryOutput, queryOptions } from '../../queries'
import { QueryError } from '../dashboard/query-state'
import { Icon } from '../icon'
import { Badge } from '../ui/badge'
import { buttonVariants } from '../ui/button'

export function workspaceChoices(directory: QueryOutput['workspaces']['list']) {
  return [
    { ...directory.personal, role: 'owner' as const },
    ...directory.shared.map((item) => ({ ...item, kind: 'shared' as const })),
  ]
}
export type WorkspaceChoice = ReturnType<typeof workspaceChoices>[number]

export function WorkspaceFilter({
  spaces,
  value,
  onChange,
}: {
  spaces: Pick<WorkspaceChoice, 'id' | 'name'>[]
  value: string
  onChange: (id: string) => void
}) {
  return (
    <select
      aria-label="Filter by workspace"
      className="h-9 max-w-full rounded-lg border bg-background px-3 text-sm"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">All workspaces</option>
      {spaces.map((space) => (
        <option key={space.id} value={space.id}>
          {space.name}
        </option>
      ))}
    </select>
  )
}

export function WorkspaceDirectory({ personalId }: { personalId: string }) {
  const directory = useQuery(queryOptions.workspaces.list(personalId))
  return (
    <main className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Workspaces</h1>
        <Link className={buttonVariants()} to="/workspaces/new">
          <Icon name="plus" />
          Create Shared Workspace
        </Link>
      </header>
      {directory.error ? (
        <QueryError
          title="Workspaces could not be loaded"
          message={directory.error.message}
          onRetry={() => void directory.refetch()}
        />
      ) : directory.data ? (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {workspaceChoices(directory.data).map((space) => (
            <li key={space.id}>
              <Link
                to="/workspaces/$workspaceId"
                params={{ workspaceId: space.id }}
                aria-label={`${space.name} (${space.kind === 'personal' ? 'Personal' : 'Shared'})`}
                className="flex items-center gap-3 p-4 hover:bg-muted/60"
              >
                <span className="grid size-10 place-items-center rounded-lg border bg-background">
                  <Icon
                    name={space.kind === 'personal' ? 'user' : 'workspaces'}
                    className="size-4"
                  />
                </span>
                <span className="min-w-0 flex-1 truncate font-medium">
                  {space.name}
                  <span className="block text-xs font-normal text-muted-foreground">
                    {space.kind === 'personal' ? 'Personal' : 'Shared'}
                  </span>
                </span>
                <Badge variant="secondary">{workspaceRoleLabels[space.role]}</Badge>
                <Icon name="chevronRight" className="size-4 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p role="status">Loading Workspaces…</p>
      )}
    </main>
  )
}
