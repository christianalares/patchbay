import {
  columnOrderingFeature,
  columnSizingFeature,
  columnVisibilityFeature,
  createColumnHelper,
  createSortedRowModel,
  rowSortingFeature,
  sortFn_basic,
  sortFn_text,
  tableFeatures,
} from '@tanstack/react-table'
import claudeCodeLogo from '../../assets/client-logos/claude-code.svg'
import codexLogo from '../../assets/client-logos/codex.svg'
import raycastLogo from '../../assets/client-logos/raycast.svg'
import type { QueryOutput } from '../../queries'
import { ClientLabel } from '../dashboard/client-label'
import { Icon } from '../icon'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { CollapsibleTrigger } from '../ui/collapsible'

export type WorkspaceActivityRow = QueryOutput['activity']['recent'][number] & {
  workspaceName: string
}

const clientIcons = new Map([
  ['claudecode', claudeCodeLogo],
  ['codex', codexLogo],
  ['raycast', raycastLogo],
])

export const activityTableFeatures = tableFeatures({
  columnOrderingFeature,
  columnSizingFeature,
  columnVisibilityFeature,
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { basic: sortFn_basic, text: sortFn_text },
})

export const outcomeBadge = {
  Completed: 'success',
  Failed: 'destructive',
  'Outcome unknown': 'warning',
} as const satisfies Record<WorkspaceActivityRow['outcome'], string>

export const callTime = new Intl.DateTimeFormat('en-GB', {
  timeStyle: 'medium',
  timeZone: 'UTC',
})

export const callDuration = new Intl.NumberFormat('en-GB')

const column = createColumnHelper<typeof activityTableFeatures, WorkspaceActivityRow>()

export const activityColumns = column.columns([
  column.accessor((call) => call.clientLabel ?? call.actor, {
    id: 'client',
    header: 'Client',
    size: 216,
    sortFn: 'text',
    cell: ({ row, getValue, table }) => {
      const { tool, connection, clientLogo, workspaceName, at } = row.original
      const clientIcon = clientLogo ? clientIcons.get(clientLogo) : undefined

      return (
        <div className="min-w-0">
          <div
            data-monochrome={clientIcon === codexLogo || undefined}
            className="flex min-w-0 [&_[title]]:min-w-0 dark:data-monochrome:[&_[data-slot=avatar-image]]:invert"
          >
            <ClientLabel label={getValue()} icon={clientIcon} />
          </div>
          <div className="space-y-0.5 pt-1 text-xs text-muted-foreground @min-[54rem]:hidden">
            {table.getColumn('tool')?.getIsVisible() && (
              <code title={`${connection} · ${tool}`} className="block truncate">
                {tool}
              </code>
            )}
            {table.getColumn('workspaceName')?.getIsVisible() && (
              <span className="block truncate">{workspaceName}</span>
            )}
            {table.getColumn('at')?.getIsVisible() &&
              !table.getColumn('outcome')?.getIsVisible() && <CompactCallTime at={at} />}
          </div>
        </div>
      )
    },
  }),
  column.accessor('tool', {
    header: 'Tool',
    size: 170,
    sortFn: 'text',
    cell: ({ row, getValue }) => {
      return (
        <>
          <code title={getValue()} className="block truncate text-xs font-medium">
            {getValue()}
          </code>
          <span
            title={row.original.connection}
            className="block truncate text-xs text-muted-foreground"
          >
            {row.original.connection}
          </span>
        </>
      )
    },
  }),
  column.accessor('workspaceName', {
    header: 'Workspace',
    size: 166,
    sortFn: 'text',
    cell: ({ getValue }) => {
      return (
        <Badge variant="secondary" title={getValue()} className="max-w-full">
          <span className="truncate">{getValue()}</span>
        </Badge>
      )
    },
  }),
  column.accessor('outcome', {
    header: 'Outcome',
    size: 152,
    sortFn: 'text',
    cell: ({ getValue, row, table }) => {
      return (
        <>
          <Badge variant={outcomeBadge[getValue()]} className="max-w-full" title={getValue()}>
            <span className="truncate">{getValue()}</span>
          </Badge>
          {table.getColumn('at')?.getIsVisible() && <CompactCallTime at={row.original.at} />}
        </>
      )
    },
  }),
  column.accessor('at', {
    header: 'Time (UTC)',
    size: 106,
    sortFn: 'basic',
    cell: ({ getValue }) => {
      return (
        <time
          dateTime={new Date(getValue()).toISOString()}
          className="text-xs text-muted-foreground tabular-nums"
        >
          {callTime.format(getValue())}
        </time>
      )
    },
  }),
  column.accessor((call) => (call.own ? 'You' : call.actor), {
    id: 'actor',
    header: 'Caller',
    size: 132,
    sortFn: 'text',
    cell: ({ getValue }) => <span className="block truncate">{getValue()}</span>,
  }),
  column.accessor('clientIpAddress', {
    header: 'IP address',
    size: 138,
    sortFn: 'text',
    cell: ({ getValue }) => <DiagnosticValue value={getValue()} />,
  }),
  column.accessor('clientUserAgent', {
    header: 'User-Agent',
    size: 190,
    sortFn: 'text',
    cell: ({ getValue }) => <DiagnosticValue value={getValue()} />,
  }),
  column.accessor('durationMs', {
    header: 'Duration',
    size: 99,
    sortFn: 'basic',
    cell: ({ getValue }) => {
      return <span className="text-xs tabular-nums">{callDuration.format(getValue())} ms</span>
    },
  }),
  column.accessor('code', {
    header: 'Code',
    size: 147,
    sortFn: 'text',
    cell: ({ getValue }) => <DiagnosticValue value={getValue()} />,
  }),
  column.display({
    id: 'details',
    header: 'Details',
    size: 48,
    minSize: 48,
    maxSize: 48,
    enableHiding: false,
    cell: ({ row }) => {
      const { tool, at } = row.original

      return (
        <CollapsibleTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground aria-expanded:[&_svg]:rotate-90"
            />
          }
          aria-label={`Details for ${tool} at ${callTime.format(at)} UTC`}
        >
          <Icon
            name="chevronRight"
            className="motion-safe:transition-transform motion-safe:duration-200"
          />
        </CollapsibleTrigger>
      )
    },
  }),
])

function CompactCallTime({ at }: { at: number }) {
  return (
    <time
      dateTime={new Date(at).toISOString()}
      className="mt-0.5 block text-xs text-muted-foreground tabular-nums @min-[54rem]:hidden"
    >
      {callTime.format(at)} UTC
    </time>
  )
}

function DiagnosticValue({ value }: { value: string | null }) {
  return (
    <span
      title={value ?? undefined}
      className="block truncate font-mono text-xs text-muted-foreground"
    >
      {value ?? '—'}
    </span>
  )
}
