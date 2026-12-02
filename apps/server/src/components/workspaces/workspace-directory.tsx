import { workspaceRoleLabels } from '@patchbay/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { accessibleWorkspaceData } from '../../lib/connection-workspace'
import { type QueryOutput, queryOptions } from '../../queries'
import { QueryError } from '../dashboard/query-state'
import { Icon } from '../icon'
import { Badge } from '../ui/badge'
import { buttonVariants } from '../ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'

export function workspaceChoices(directory: QueryOutput['workspaces']['list']) {
  return [
    { ...directory.personal, role: 'owner' as const },
    ...directory.shared.map((item) => ({ ...item, kind: 'shared' as const })),
  ]
}
export type WorkspaceChoice = ReturnType<typeof workspaceChoices>[number]

const ALL_WORKSPACES = 'all'

export function useWorkspaceFilter<T extends { id: string; name: string }>(spaces: T[]) {
  const [ids, setIds] = useState<string[]>([])
  const selected = spaces.filter((space) => ids.includes(space.id))

  return {
    visible: selected.length ? selected : spaces,
    selected,
    control: { spaces, value: selected.map((space) => space.id), onChange: setIds },
  }
}

export function WorkspaceFilter({
  spaces,
  value,
  onChange,
}: {
  spaces: Pick<WorkspaceChoice, 'id' | 'name'>[]
  value: string[]
  onChange: (ids: string[]) => void
}) {
  const items = [
    { value: ALL_WORKSPACES, label: 'All workspaces' },
    ...spaces.map((space) => ({ value: space.id, label: space.name })),
  ]
  return (
    <Select
      multiple
      items={items}
      value={value.length ? value : [ALL_WORKSPACES]}
      onValueChange={(next) => {
        if (value.length && next.includes(ALL_WORKSPACES)) {
          onChange([])
          return
        }
        onChange(next.filter((id) => id !== ALL_WORKSPACES))
      }}
    >
      <SelectTrigger size="lg" aria-label="Filter by workspace" className="max-w-full min-w-44">
        <SelectValue>
          {value.length > 1
            ? `${value.length} workspaces`
            : items.find((item) => item.value === (value[0] ?? ALL_WORKSPACES))?.label}
        </SelectValue>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        {items.map((item) => {
          return (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          )
        })}
      </SelectContent>
    </Select>
  )
}

export function WorkspaceDirectory({ personalId }: { personalId: string }) {
  const directory = useQuery(queryOptions.workspaces.list(personalId))
  const data = accessibleWorkspaceData(directory)

  return (
    <main className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Workspaces</h1>
        <Link className={buttonVariants()} to="/workspaces/new">
          <Icon name="plus" />
          Create Shared Workspace
        </Link>
      </header>
      {directory.error && (
        <QueryError
          title="Workspaces could not be loaded"
          message={directory.error.message}
          onRetry={() => void directory.refetch()}
        />
      )}
      {data ? (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {workspaceChoices(data).map((space) => {
            return (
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
            )
          })}
        </ul>
      ) : (
        !directory.error && <p role="status">Loading Workspaces…</p>
      )}
    </main>
  )
}
