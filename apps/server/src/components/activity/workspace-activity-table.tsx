import { functionalUpdate, type Row, useTable } from '@tanstack/react-table'
import { type CSSProperties, type ReactNode, useState } from 'react'
import { DashboardTable } from '../dashboard/dashboard-table'
import { EmptyState } from '../dashboard/query-state'
import { Icon } from '../icon'
import { Collapsible, CollapsibleContent } from '../ui/collapsible'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table'
import {
  ActivityColumnResize,
  ActivityColumnsControl,
  type WorkspaceActivityTableInstance,
} from './workspace-activity-column-controls'
import {
  activityColumns,
  activityTableFeatures,
  callDuration,
  type WorkspaceActivityRow,
} from './workspace-activity-columns'
import {
  type ActivityTablePreferences,
  defaultActivityTable,
} from './workspace-activity-preferences'

const desktopCell = 'hidden @min-[54rem]:table-cell'
const detailsGrid =
  'grid grid-rows-[1fr] group-data-starting-style/disclosure:grid-rows-[0fr] group-data-ending-style/disclosure:grid-rows-[0fr] motion-safe:transition-[grid-template-rows] motion-safe:duration-200'
const dateTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'medium',
  timeZone: 'UTC',
})

export function WorkspaceActivityTable({
  calls,
  filters,
  emptyTitle,
  preferences,
  onPreferencesChange,
}: {
  calls: WorkspaceActivityRow[]
  filters: ReactNode
  emptyTitle?: string | undefined
  preferences: ActivityTablePreferences
  onPreferencesChange: (
    update: (view: ActivityTablePreferences) => ActivityTablePreferences,
  ) => void
}) {
  const columnVisibility: Record<string, boolean> = {
    ...defaultActivityTable.columnVisibility,
    ...preferences.columnVisibility,
    details: true,
  }
  const hasVisibleColumn = activityColumns.some((column) => {
    const id = column.id ?? ('accessorKey' in column ? String(column.accessorKey) : undefined)

    return id !== undefined && id !== 'details' && columnVisibility[id] !== false
  })
  if (!hasVisibleColumn) {
    columnVisibility.client = true
  }

  const table = useTable({
    features: activityTableFeatures,
    columns: activityColumns,
    data: calls,
    getRowId: (call) => call.id,
    enableMultiSort: false,
    enableSortingRemoval: false,
    initialState: defaultActivityTable,
    state: {
      ...preferences,
      columnOrder: [
        'client',
        ...new Set(preferences.columnOrder.filter((id) => id !== 'client' && id !== 'details')),
      ],
      columnVisibility,
    },
    onColumnOrderChange: (update) =>
      onPreferencesChange((view) => ({
        ...view,
        columnOrder: functionalUpdate(update, view.columnOrder),
      })),
    onColumnVisibilityChange: (update) =>
      onPreferencesChange((view) => ({
        ...view,
        columnVisibility: functionalUpdate(update, view.columnVisibility),
      })),
    onColumnSizingChange: (update) =>
      onPreferencesChange((view) => ({
        ...view,
        columnSizing: functionalUpdate(update, view.columnSizing),
      })),
    onSortingChange: (update) =>
      onPreferencesChange((view) => ({ ...view, sorting: functionalUpdate(update, view.sorting) })),
  })
  const visibleColumns = table.getVisibleLeafColumns()
  const desktopColumns = new Set<string>()
  if (columnVisibility.client !== false) {
    desktopColumns.add('tool')
    desktopColumns.add('workspaceName')
  }
  if (columnVisibility.client !== false || columnVisibility.outcome !== false) {
    desktopColumns.add('at')
  }
  const compactColumns = visibleColumns.filter(({ id }) => !desktopColumns.has(id))
  const { rows } = table.getRowModel()
  function growColumn(columns: typeof visibleColumns) {
    const dataColumns = columns.filter(({ id }) => id !== 'details').map(({ id }) => id)
    const resized = dataColumns.indexOf(preferences.lastResizedColumn ?? '')
    const candidates = [
      ...dataColumns.slice(resized + 1),
      ...dataColumns.slice(0, Math.max(0, resized)),
    ]
    if (resized < 0 && candidates.includes('tool')) {
      return 'tool'
    }

    return (
      candidates.find((id) => !Object.hasOwn(preferences.columnSizing, id)) ??
      candidates[0] ??
      dataColumns[0]
    )
  }

  const wideGrow = growColumn(visibleColumns)
  const compactGrow = growColumn(compactColumns)
  const widths = {
    '--activity-compact-width': `${compactColumns.reduce((size, column) => size + (column.id === compactGrow && !Object.hasOwn(preferences.columnSizing, column.id) ? 84 : column.getSize()), 0)}px`,
    '--activity-wide-width': `${table.getTotalSize()}px`,
  } as CSSProperties

  return (
    <section aria-label="Recent tool calls" className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {filters}
        <ActivityColumnsControl
          table={table}
          onReset={() => onPreferencesChange(() => defaultActivityTable)}
        />
        <p
          role="status"
          className="sr-only text-xs text-muted-foreground tabular-nums @2xl:not-sr-only @2xl:ml-auto"
        >
          {rows.length} {rows.length === 1 ? 'call' : 'calls'}
        </p>
      </div>
      {rows.length ? (
        <DashboardTable
          aria-label="Activity calls"
          className="w-full table-fixed min-w-(--activity-compact-width) @min-[54rem]:min-w-(--activity-wide-width) [&_tbody:not(:last-child)>tr]:border-b"
          style={widths}
        >
          <TableHeader>
            {table.getHeaderGroups().map((group) => {
              return (
                <TableRow key={group.id}>
                  {group.headers.map((header) => {
                    const { column } = header
                    const sort = column.getIsSorted()
                    const label =
                      typeof column.columnDef.header === 'string'
                        ? column.columnDef.header
                        : column.id

                    return (
                      <TableHead
                        key={header.id}
                        scope="col"
                        colSpan={header.colSpan}
                        data-resize-column={column.id === 'details' ? undefined : column.id}
                        style={{ '--column-width': `${header.getSize()}px` } as CSSProperties}
                        className={`relative ${desktopColumns.has(column.id) ? desktopCell : ''} ${column.id === compactGrow ? 'w-auto' : 'w-(--column-width)'} ${column.id === wideGrow ? '@min-[54rem]:w-auto' : '@min-[54rem]:w-(--column-width)'}`}
                        aria-sort={sort ? (sort === 'asc' ? 'ascending' : 'descending') : undefined}
                      >
                        {column.id === 'details' ? (
                          <span className="sr-only">Details</span>
                        ) : column.getCanSort() ? (
                          <button
                            type="button"
                            className="inline-flex h-full max-w-full cursor-pointer items-center gap-1 rounded-sm text-left hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                            onClick={column.getToggleSortingHandler()}
                          >
                            <span className="truncate">
                              <table.FlexRender header={header} />
                            </span>
                            {sort ? (
                              <Icon
                                name="chevronRight"
                                className={
                                  sort === 'asc' ? 'size-3 -rotate-90' : 'size-3 rotate-90'
                                }
                              />
                            ) : (
                              <Icon name="chevronsUpDown" className="size-3 opacity-60" />
                            )}
                          </button>
                        ) : (
                          <table.FlexRender header={header} />
                        )}
                        {column.id !== 'details' && (
                          <ActivityColumnResize
                            label={label}
                            onResize={(width, measured) =>
                              onPreferencesChange((view) => ({
                                ...view,
                                columnSizing: {
                                  ...view.columnSizing,
                                  ...measured,
                                  [column.id]: width,
                                },
                                lastResizedColumn: column.id,
                              }))
                            }
                            onReset={() => column.resetSize()}
                          />
                        )}
                      </TableHead>
                    )
                  })}
                </TableRow>
              )
            })}
          </TableHeader>
          {rows.map((row) => {
            return (
              <ActivityCallRow
                key={row.id}
                table={table}
                row={row}
                desktopColumns={desktopColumns}
                compactColumnCount={compactColumns.length}
                columnCount={visibleColumns.length}
              />
            )
          })}
        </DashboardTable>
      ) : emptyTitle ? (
        <EmptyState title={emptyTitle} icon="activity" />
      ) : null}
    </section>
  )
}

function ActivityCallRow({
  table,
  row,
  desktopColumns,
  compactColumnCount,
  columnCount,
}: {
  table: WorkspaceActivityTableInstance
  row: Row<typeof activityTableFeatures, WorkspaceActivityRow>
  desktopColumns: ReadonlySet<string>
  compactColumnCount: number
  columnCount: number
}) {
  const [open, setOpen] = useState(false)

  return (
    <Collapsible render={<TableBody />} open={open} onOpenChange={setOpen}>
      <TableRow
        className="cursor-pointer"
        onClick={(event) => {
          if (
            event.target instanceof Element &&
            !event.target.closest('button, a, input') &&
            !window.getSelection()?.toString()
          ) {
            setOpen((current) => !current)
          }
        }}
      >
        {row.getVisibleCells().map((cell) => {
          const { id } = cell.column

          return (
            <TableCell
              key={cell.id}
              className={
                desktopColumns.has(id)
                  ? desktopCell
                  : id === 'details'
                    ? 'text-right [&]:px-2 [&]:py-1'
                    : 'overflow-hidden'
              }
            >
              <table.FlexRender cell={cell} />
            </TableCell>
          )
        })}
      </TableRow>
      <CollapsibleContent
        aria-hidden={!open || undefined}
        render={<TableRow />}
        className="group/disclosure bg-muted/20 hover:bg-muted/20 data-starting-style:opacity-0 data-ending-style:opacity-0 motion-safe:transition-opacity motion-safe:duration-200"
      >
        <TableCell
          colSpan={compactColumnCount}
          className="p-0! whitespace-normal @min-[54rem]:hidden"
        >
          <div className={detailsGrid}>
            <WorkspaceCallDetails call={row.original} />
          </div>
        </TableCell>
        <TableCell
          colSpan={columnCount}
          className="hidden p-0! whitespace-normal @min-[54rem]:table-cell"
        >
          <div className={detailsGrid}>
            <WorkspaceCallDetails call={row.original} />
          </div>
        </TableCell>
      </CollapsibleContent>
    </Collapsible>
  )
}

function WorkspaceCallDetails({ call }: { call: WorkspaceActivityRow }) {
  return (
    <div className="min-h-0 overflow-hidden">
      <dl className="grid max-w-4xl grid-cols-2 gap-3 px-3 py-3.5 text-xs @min-[54rem]:grid-cols-4">
        {[
          ['Caller', call.own ? 'You' : call.actor],
          ['Workspace', call.workspaceName],
          ['Connection', call.connection],
          ['Time', `${dateTime.format(call.at)} UTC`],
          ['IP address', call.clientIpAddress ?? 'Unavailable'],
          ['User-Agent', call.clientUserAgent ?? 'Unavailable'],
          ['Duration', `${callDuration.format(call.durationMs)} ms`],
          ['Code', call.code ?? '—'],
        ].map(([label, value]) => {
          return (
            <div key={label}>
              <dt className="mb-1 text-muted-foreground">{label}</dt>
              <dd className="wrap-anywhere">{value}</dd>
            </div>
          )
        })}
      </dl>
    </div>
  )
}
