import { useQueries, useQuery } from '@tanstack/react-query'
import { accessibleWorkspaceData } from '../../lib/connection-workspace'
import { queryOptions } from '../../queries'
import { outcomeBadge } from '../activity/workspace-activity-columns'
import {
  activityOutcomeFilter,
  getActivityPreset,
  useActivityPreferences,
} from '../activity/workspace-activity-preferences'
import { WorkspaceActivityTable } from '../activity/workspace-activity-table'
import { WorkspaceCallVolume } from '../activity/workspace-activity-volume'
import { PageHeading } from '../dashboard/page-heading'
import { LoadingRows, QueryError } from '../dashboard/query-state'
import { ActivityPageSearchForm } from '../forms/activity-page-search-form'
import { Icon } from '../icon'
import { PageMain } from '../page'
import { Button } from '../ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { getWorkspaceFilter, WorkspaceFilter, workspaceChoices } from './workspace-directory'

const outcomeItems = [
  { value: 'all', label: 'All outcomes' },
  ...Object.keys(outcomeBadge).map((outcome) => ({ value: outcome, label: outcome })),
]

export function WorkspaceActivity({ personalId }: { personalId: string }) {
  const preferences = useActivityPreferences(personalId)
  const directory = useQuery(queryOptions.workspaces.list(personalId))
  const data = accessibleWorkspaceData(directory)
  const spaces = data ? workspaceChoices(data) : []
  const selected = spaces.find(({ id }) => id === preferences.view.workspaceId)
  const { visible, control } = getWorkspaceFilter(spaces, selected?.id, (workspaceId) => {
    preferences.update({ workspaceId: workspaceId ?? null })
  })
  const queries = useQueries({
    queries: visible.map((space) =>
      queryOptions.activity.recent({ personalId, workspaceId: space.id }),
    ),
  })
  const calls = visible.flatMap((space, index) => {
    return (accessibleWorkspaceData(queries[index]) ?? [])
      .filter((entry) => space.role !== 'member' || entry.own)
      .map((entry) => ({ ...entry, workspaceName: space.name }))
  })
  const error = directory.error ?? queries.find((query) => query.error)?.error
  const pending = directory.isPending || queries.some((query) => query.isPending)
  const refreshing = directory.isFetching || queries.some((query) => query.isFetching)

  function refresh() {
    void directory.refetch()
    for (const query of queries) {
      void query.refetch()
    }
  }

  const { view, update, updateTable, ready } = preferences
  const query = view.search.trim().toLowerCase()
  const selection = view.timeSelection
  const now = calls.reduce((latest, call) => Math.max(latest, call.at + 1), Date.now() + 1)
  const range =
    selection.kind === 'custom'
      ? selection.range
      : { start: now - getActivityPreset(selection.preset).duration, end: now }
  const matches = calls.filter((call) => {
    if (view.outcome !== 'all' && call.outcome !== view.outcome) {
      return false
    }

    return [
      call.tool,
      call.connection,
      call.clientLabel,
      call.actor,
      call.own ? 'You' : null,
      call.workspaceName,
      call.clientIpAddress,
      call.clientUserAgent,
      call.code,
    ]
      .join(' ')
      .toLowerCase()
      .includes(query)
  })
  const rows = matches.filter((call) => call.at >= range.start && call.at < range.end)
  const emptyTitle = calls.length
    ? 'No calls match this view'
    : 'No recent tool calls in this view.'

  return (
    <PageMain className="@container">
      <PageHeading
        title="Activity"
        description="Recent provider tool calls. The server keeps the latest 250 in memory across workspaces."
        actions={
          <Button variant="outline" disabled={refreshing} onClick={refresh}>
            <Icon name="rotateClockwise" data-icon="inline-start" />
            Refresh activity
          </Button>
        }
      />
      {error && (
        <QueryError
          title="Activity could not be loaded"
          message={error.message}
          onRetry={refresh}
        />
      )}
      {pending && <LoadingRows label="Loading activity…" />}
      {ready && !pending && !error && (
        <WorkspaceCallVolume
          calls={matches}
          range={range}
          selection={selection}
          onSelect={(timeSelection) => update({ timeSelection })}
        />
      )}
      <WorkspaceActivityTable
        calls={rows}
        emptyTitle={error || pending ? undefined : emptyTitle}
        preferences={view.table}
        onPreferencesChange={updateTable}
        filters={
          <>
            <ActivityPageSearchForm
              label="Search Activity"
              placeholder="Search tools, clients, IP addresses…"
              value={view.search}
              onChange={(search) => update({ search })}
            />
            <WorkspaceFilter {...control} />
            <Select
              items={outcomeItems}
              value={view.outcome}
              onValueChange={(next) =>
                update({ outcome: activityOutcomeFilter.catch('all').parse(next) })
              }
            >
              <SelectTrigger aria-label="Filter by outcome" className="min-w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                {outcomeItems.map(({ value, label }) => {
                  return (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  )
                })}
              </SelectContent>
            </Select>
          </>
        }
      />
    </PageMain>
  )
}
