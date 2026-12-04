import { useQueries, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { accessibleWorkspaceData } from '../../lib/connection-workspace'
import { queryOptions } from '../../queries'
import { outcomeBadge } from '../activity/workspace-activity-columns'
import { WorkspaceActivityTable } from '../activity/workspace-activity-table'
import {
  activityBucketStart,
  activityTimeRange,
  activityWindow,
  WorkspaceCallVolume,
} from '../activity/workspace-activity-volume'
import { PageHeading } from '../dashboard/page-heading'
import { LoadingRows, QueryError } from '../dashboard/query-state'
import { ActivityPageSearchForm } from '../forms/activity-page-search-form'
import { Icon } from '../icon'
import { PageMain } from '../page'
import { Button } from '../ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { useWorkspaceFilter, WorkspaceFilter, workspaceChoices } from './workspace-directory'

const outcomeItems = [
  { value: 'all', label: 'All outcomes' },
  ...Object.keys(outcomeBadge).map((outcome) => ({ value: outcome, label: outcome })),
]

export function WorkspaceActivity({ personalId }: { personalId: string }) {
  const [search, setSearch] = useState('')
  const [outcome, setOutcome] = useState('all')
  const [bucket, setBucket] = useState<number>()
  const directory = useQuery(queryOptions.workspaces.list(personalId))
  const data = accessibleWorkspaceData(directory)
  const spaces = data ? workspaceChoices(data) : []
  const { visible, control } = useWorkspaceFilter(spaces)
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
  const latestAt = calls.reduce<number | undefined>((latest, call) => {
    return latest === undefined ? call.at : Math.max(latest, call.at)
  }, undefined)
  const range = activityWindow(latestAt ?? Date.now())
  const selection =
    bucket !== undefined && bucket >= range.start && bucket < range.end ? bucket : undefined
  const query = search.trim().toLowerCase()
  const matches = calls.filter((call) => {
    if (outcome !== 'all' && call.outcome !== outcome) {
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
  const rows =
    selection === undefined
      ? matches
      : matches.filter((call) => activityBucketStart(call.at) === selection)
  const error = directory.error ?? queries.find((query) => query.error)?.error
  const pending = directory.isPending || queries.some((query) => query.isPending)
  const emptyTitle =
    query || outcome !== 'all' || selection !== undefined
      ? 'No calls match these filters'
      : 'No recent tool calls in this view.'

  function refresh() {
    void directory.refetch()
    for (const query of queries) {
      void query.refetch()
    }
  }

  return (
    <PageMain className="@container">
      <PageHeading
        title="Activity"
        description="Recent provider tool calls since the server started. Up to 250 calls are kept across workspaces."
        actions={
          <Button
            variant="outline"
            disabled={directory.isFetching || queries.some((query) => query.isFetching)}
            onClick={refresh}
          >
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
      {!pending && !error && (
        <WorkspaceCallVolume
          calls={matches}
          range={range}
          selected={selection}
          onSelect={setBucket}
        />
      )}
      <WorkspaceActivityTable
        calls={rows}
        emptyTitle={error || pending ? undefined : emptyTitle}
        filters={
          <>
            <ActivityPageSearchForm
              label="Search Activity"
              placeholder="Search tools, clients, IP addresses…"
              onChange={setSearch}
            />
            <WorkspaceFilter
              {...control}
              onChange={(workspace) => {
                setBucket(undefined)
                control.onChange(workspace)
              }}
            />
            <Select
              items={outcomeItems}
              value={outcome}
              onValueChange={(next) => setOutcome(next ?? 'all')}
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
            {selection !== undefined && (
              <Button
                variant="secondary"
                aria-label={`Clear time filter for ${activityTimeRange(selection)}`}
                onClick={() => setBucket(undefined)}
              >
                {activityTimeRange(selection)}
                <Icon name="close" data-icon="inline-end" />
              </Button>
            )}
          </>
        }
      />
    </PageMain>
  )
}
