import { useTable } from '@tanstack/react-table'
import type { CSSProperties, ReactNode } from 'react'
import { DashboardTable } from '../dashboard/dashboard-table'
import { EmptyState } from '../dashboard/query-state'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent } from '../ui/collapsible'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table'
import {
  activityColumns,
  activityTableFeatures,
  callDuration,
  type WorkspaceActivityRow,
} from './workspace-activity-columns'

const desktopColumns = new Set(['tool', 'workspaceName', 'at'])
const desktopCell = 'hidden @min-[52rem]:table-cell'
const initiallyHidden = new Set([
  'actor',
  'clientIpAddress',
  'clientUserAgent',
  'durationMs',
  'code',
])
const dateTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'medium',
  timeZone: 'UTC',
})

export function WorkspaceActivityTable({
  calls,
  filters,
  emptyTitle,
}: {
  calls: WorkspaceActivityRow[]
  filters: ReactNode
  emptyTitle?: string | undefined
}) {
  const table = useTable({
    features: activityTableFeatures,
    columns: activityColumns,
    data: calls,
    getRowId: (call) => call.id,
    enableMultiSort: false,
    enableSortingRemoval: false,
    initialState: {
      columnVisibility: Object.fromEntries([...initiallyHidden].map((id) => [id, false])),
      sorting: [{ id: 'at', desc: true }],
    },
  })
  const visibleColumns = table.getVisibleLeafColumns()
  const compactColumns = visibleColumns.filter(({ id }) => !desktopColumns.has(id))
  const { rows } = table.getRowModel()
  const widths = {
    '--activity-compact-width': `${compactColumns.reduce((size, column) => size + (column.id === 'client' ? 96 : column.getSize()), 0)}px`,
    '--activity-wide-width': `${table.getTotalSize()}px`,
  } as CSSProperties

  return (
    <section aria-label="Recent tool calls" className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {filters}
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" />}>
            <Icon name="eye" data-icon="inline-start" />
            Columns
          </DropdownMenuTrigger>
          <DropdownMenuContent className="min-w-40" aria-label="Activity columns">
            {table
              .getAllLeafColumns()
              .filter((column) => column.getCanHide())
              .map((column) => {
                return (
                  <DropdownMenuCheckboxItem
                    key={column.id}
                    checked={column.getIsVisible()}
                    closeOnClick={false}
                    onCheckedChange={(checked) => {
                      column.toggleVisibility(checked)
                      if (!checked && column.getIsSorted()) {
                        table.resetSorting()
                      }
                    }}
                  >
                    {typeof column.columnDef.header === 'string'
                      ? column.columnDef.header
                      : column.id}
                  </DropdownMenuCheckboxItem>
                )
              })}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                table.resetColumnVisibility()
                if (initiallyHidden.has(table.state.sorting[0]?.id ?? '')) {
                  table.resetSorting()
                }
              }}
            >
              Reset columns
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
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
          className="table-fixed min-w-(--activity-compact-width) @min-[52rem]:min-w-(--activity-wide-width) [&_tbody:not(:last-child)>tr]:border-b"
          style={widths}
        >
          <TableHeader>
            {table.getHeaderGroups().map((group) => {
              return (
                <TableRow key={group.id}>
                  {group.headers.map((header) => {
                    const { column } = header
                    const sort = column.getIsSorted()

                    return (
                      <TableHead
                        key={header.id}
                        scope="col"
                        colSpan={header.colSpan}
                        style={
                          column.id === 'tool'
                            ? undefined
                            : ({ '--column-width': `${header.getSize()}px` } as CSSProperties)
                        }
                        className={
                          column.id === 'client'
                            ? '@min-[52rem]:w-(--column-width)'
                            : desktopColumns.has(column.id)
                              ? `${desktopCell} w-(--column-width)`
                              : 'w-(--column-width)'
                        }
                        aria-sort={sort ? (sort === 'asc' ? 'ascending' : 'descending') : undefined}
                      >
                        {column.id === 'details' ? (
                          <span className="sr-only">Details</span>
                        ) : column.getCanSort() ? (
                          <button
                            type="button"
                            className="inline-flex h-full items-center gap-1 rounded-sm text-left hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                            onClick={column.getToggleSortingHandler()}
                          >
                            <table.FlexRender header={header} />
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
                      </TableHead>
                    )
                  })}
                </TableRow>
              )
            })}
          </TableHeader>
          {rows.map((row) => {
            return (
              <Collapsible key={row.id} render={<TableBody />}>
                <TableRow>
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
                              : undefined
                        }
                      >
                        <table.FlexRender cell={cell} />
                      </TableCell>
                    )
                  })}
                </TableRow>
                <CollapsibleContent render={<TableRow className="bg-muted/20 hover:bg-muted/20" />}>
                  <TableCell
                    colSpan={compactColumns.length}
                    className="whitespace-normal @min-[52rem]:hidden"
                  >
                    <WorkspaceCallDetails call={row.original} />
                  </TableCell>
                  <TableCell
                    colSpan={visibleColumns.length}
                    className="hidden whitespace-normal @min-[52rem]:table-cell"
                  >
                    <WorkspaceCallDetails call={row.original} />
                  </TableCell>
                </CollapsibleContent>
              </Collapsible>
            )
          })}
        </DashboardTable>
      ) : emptyTitle ? (
        <EmptyState title={emptyTitle} icon="activity" />
      ) : null}
    </section>
  )
}

function WorkspaceCallDetails({ call }: { call: WorkspaceActivityRow }) {
  return (
    <dl className="grid max-w-4xl grid-cols-2 gap-3 py-1 text-xs @min-[52rem]:grid-cols-4">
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
  )
}
