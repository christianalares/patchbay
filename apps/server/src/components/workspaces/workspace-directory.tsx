import { workspaceRoleLabels } from '@patchbay/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { accessibleWorkspaceData } from '../../lib/connection-workspace'
import { type QueryOutput, queryOptions } from '../../queries'
import { PageHeading } from '../dashboard/page-heading'
import { LoadingRows, QueryError } from '../dashboard/query-state'
import { Icon } from '../icon'
import { PageMain } from '../page'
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

export function botWorkspaceChoices(directory: QueryOutput['workspaces']['list'] | undefined) {
  return directory?.capabilities.bots
    ? workspaceChoices(directory).filter((space) => space.role !== 'member')
    : []
}

const ALL_WORKSPACES = 'all'

export function useWorkspaceFilter<T extends { id: string; name: string }>(spaces: T[]) {
  const [id, setId] = useState<string>()
  const selected = spaces.find((space) => space.id === id)

  return getWorkspaceFilter(spaces, selected?.id, setId)
}

export function getWorkspaceFilter<T extends { id: string; name: string }>(
  spaces: T[],
  workspaceId: string | undefined,
  onChange: (id: string | undefined) => void,
) {
  const visible = workspaceId ? spaces.filter((space) => space.id === workspaceId) : spaces
  return {
    visible,
    selected: workspaceId ? visible[0] : undefined,
    control: { spaces, value: workspaceId, onChange },
  }
}

export function WorkspaceFilter({
  spaces,
  value,
  onChange,
}: {
  spaces: Pick<WorkspaceChoice, 'id' | 'name'>[]
  value: string | undefined
  onChange: (id: string | undefined) => void
}) {
  const items = [
    { value: ALL_WORKSPACES, label: 'All workspaces' },
    ...spaces.map((space) => ({ value: space.id, label: space.name })),
  ]
  return (
    <Select
      items={items}
      value={value ?? ALL_WORKSPACES}
      onValueChange={(next) => onChange(next === ALL_WORKSPACES ? undefined : (next ?? undefined))}
    >
      <SelectTrigger aria-label="Filter by workspace" className="max-w-full min-w-44">
        <SelectValue />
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
    <PageMain>
      <PageHeading
        title="Workspaces"
        actions={
          <Link className={buttonVariants()} to="/workspaces/new">
            <Icon name="plus" data-icon="inline-start" />
            Create Shared Workspace
          </Link>
        }
      />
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
                  className="flex items-center gap-3 px-4 py-3 hover:bg-muted/60"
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
        !directory.error && <LoadingRows label="Loading Workspaces…" />
      )}
    </PageMain>
  )
}
