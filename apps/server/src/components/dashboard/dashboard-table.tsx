import { cn } from 'cn'
import type { ComponentProps } from 'react'
import { Table } from '../ui/table'

export function DashboardTable({
  className,
  containerClassName,
  'aria-label': label,
  ...props
}: ComponentProps<typeof Table> & { 'aria-label': string; containerClassName?: string }) {
  return (
    <section
      aria-label={`${label} table`}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users can scroll the table horizontally.
      tabIndex={0}
      className={cn(
        'min-w-0 overflow-x-auto rounded-xl border bg-card focus-visible:outline-2 focus-visible:outline-ring [&>[data-slot=table-container]]:overflow-visible',
        containerClassName,
      )}
    >
      <Table
        aria-label={label}
        className={cn(
          '[&_thead]:bg-muted/40 [&_thead_tr]:hover:bg-transparent [&_th]:h-9 [&_th]:px-3 [&_th]:text-xs [&_th]:text-muted-foreground [&_td]:px-3 [&_td]:py-2.5',
          className,
        )}
        {...props}
      />
    </section>
  )
}
