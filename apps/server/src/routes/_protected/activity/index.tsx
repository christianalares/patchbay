import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { exportActivityPage } from '../../../components/activity/activity-csv'
import { ActivityTable } from '../../../components/activity/activity-table'
import { MetricCard } from '../../../components/dashboard/metric-card'
import { PageHeading } from '../../../components/dashboard/page-heading'
import { EmptyState, LoadingRows, QueryError } from '../../../components/dashboard/query-state'
import { ActivityFilterForm } from '../../../components/forms/activity-filter-form'
import { ActivityPageSearchForm } from '../../../components/forms/activity-page-search-form'
import { Icon } from '../../../components/icon'
import { Button } from '../../../components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../components/ui/collapsible'
import { WorkspaceActivity } from '../../../components/workspaces/workspace-activity'
import { type QueryInput, queryOptions } from '../../../queries'
import { inputValidators } from '../../../server-fns'

export const Route = createFileRoute('/_protected/activity/')({
  component: () => {
    const { personalWorkspace } = Route.useRouteContext()
    return personalWorkspace ? (
      <WorkspaceActivity key={personalWorkspace.id} personalId={personalWorkspace.id} />
    ) : (
      <Activity />
    )
  },
})
const defaults: typeof inputValidators.activity.filters._input = {
  outcome: '',
  groupId: '',
  authorizationId: '',
  connectionId: '',
  toolId: '',
  correlationId: '',
  from: '',
  to: '',
}

function Activity() {
  const [filters, setFilters] = useState<QueryInput['activity']['list'][0]>({})
  const [previous, setPrevious] = useState<Array<string | undefined>>([])
  const [cursor, setCursor] = useState<string | undefined>()
  const [search, setSearch] = useState('')
  const activityQuery = useQuery(
    queryOptions.activity.list({ ...filters, ...(cursor ? { cursor } : {}) }),
  )
  const items = activityQuery.data?.items
  const durations = items?.map((item) => item.durationMs).sort((first, second) => first - second)
  const p95 = durations?.length ? durations[Math.ceil(durations.length * 0.95) - 1] : undefined
  const visible =
    items?.filter((item) => {
      return `${item.connectionName ?? ''} ${item.toolName ?? ''} ${item.clientLabel ?? ''} ${item.clientIpAddress ?? ''} ${item.clientUserAgent ?? ''} ${item.code ?? ''}`
        .toLowerCase()
        .includes(search.trim().toLowerCase())
    }) ?? []

  return (
    <main className="min-w-0">
      <PageHeading
        title="Activity"
        description="Every tool call routed through Patchbay, newest first. Metadata is kept for 30 days."
        actions={
          <Button
            variant="outline"
            className="h-9 gap-2 px-3"
            disabled={!items?.length}
            onClick={() => exportActivityPage(visible)}
          >
            <Icon name="download" />
            Export page CSV
          </Button>
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <MetricCard title="Calls · this page" value={items?.length ?? '–'} />
        <MetricCard
          title="Denied · this page"
          value={items?.filter((item) => item.outcome === 'denied').length ?? '–'}
        />
        <MetricCard
          title="Errors · this page"
          value={
            items?.filter((item) => {
              return [
                'tool-error',
                'provider-error',
                'timed-out',
                'unknown-after-dispatch',
              ].includes(item.outcome)
            }).length ?? '–'
          }
        />
        <MetricCard
          title="p95 latency · this page"
          value={p95 === undefined ? '–' : `${p95.toLocaleString()} ms`}
        />
      </div>
      <Collapsible>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <ActivityPageSearchForm onChange={setSearch} />
          <CollapsibleTrigger render={<Button variant="outline" className="h-9 gap-2 px-3" />}>
            <Icon name="settings" />
            Filters
          </CollapsibleTrigger>
          <Button
            variant="outline"
            className="h-9 px-3"
            disabled={activityQuery.isFetching}
            onClick={() => {
              void activityQuery.refetch()
            }}
          >
            Refresh Activity
          </Button>
          {activityQuery.isFetching && (
            <span role="status" className="text-xs text-muted-foreground">
              Loading Activity…
            </span>
          )}
        </div>
        <CollapsibleContent keepMounted className="mb-4">
          <ActivityFilterForm
            id="activity-filters"
            defaults={defaults}
            pending={activityQuery.isFetching}
            onSubmit={(input) => {
              const parsed = inputValidators.activity.filters.parse(input)
              setFilters(parsed)
              setCursor(undefined)
              setPrevious([])
              if (JSON.stringify(parsed) === JSON.stringify(filters) && !cursor) {
                void activityQuery.refetch()
              }
            }}
          />
        </CollapsibleContent>
      </Collapsible>
      {activityQuery.error && (
        <div className="mb-4">
          <QueryError
            title="Activity could not be loaded"
            message="Your filters are retained. Refresh to retry, or apply filters again to restart pagination."
          />
        </div>
      )}
      {activityQuery.isPending && <LoadingRows label="Loading Activity…" />}
      {items && (
        <>
          {visible.length ? (
            <ActivityTable items={visible} />
          ) : (
            <EmptyState
              title="No calls match these filters"
              description={
                search
                  ? 'Try another page search, or clear the search field.'
                  : 'No Activity matches these filters in the last 30 days.'
              }
              icon="activity"
            />
          )}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
            <span role="status">
              Showing {visible.length} of {items.length} calls on this page
              {activityQuery.data?.nextCursor && ' · More calls available'}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                disabled={activityQuery.isFetching || previous.length === 0}
                onClick={() => {
                  setCursor(previous.at(-1))
                  setPrevious(previous.slice(0, -1))
                }}
              >
                Newer page
              </Button>
              <Button
                variant="outline"
                disabled={activityQuery.isFetching || !activityQuery.data?.nextCursor}
                onClick={() => {
                  setPrevious([...previous, cursor])
                  setCursor(activityQuery.data?.nextCursor)
                }}
              >
                Older page
              </Button>
            </div>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            Summaries and CSV export cover this loaded page. Search applies to this page; filters
            apply to retained history. Request and response contents are private.
          </p>
        </>
      )}
    </main>
  )
}
