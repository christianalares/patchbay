import { DragDropProvider } from '@dnd-kit/react'
import { isSortable, useSortable } from '@dnd-kit/react/sortable'
import type { ReactTable } from '@tanstack/react-table'
import { useId, useRef, useState } from 'react'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { Label } from '../ui/label'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../ui/popover'
import type { activityTableFeatures, WorkspaceActivityRow } from './workspace-activity-columns'
import { maximumColumnWidth, minimumColumnWidth } from './workspace-activity-preferences'

export type WorkspaceActivityTableInstance = ReactTable<
  typeof activityTableFeatures,
  WorkspaceActivityRow
>

export function ActivityColumnsControl({
  table,
  onReset,
}: {
  table: WorkspaceActivityTableInstance
  onReset: () => void
}) {
  const instance = useId()
  const [announcement, setAnnouncement] = useState('')
  const columns = table.getAllLeafColumns().filter((column) => column.getCanHide())
  const visibleCount = columns.filter((column) => column.getIsVisible()).length

  function move(current: number, index: number) {
    const order = columns.map((column) => column.id)
    const column = columns[current]

    if (!column || current < 1 || index < 1 || index >= order.length || current === index) {
      return
    }

    order.splice(current, 1)
    order.splice(index, 0, column.id)
    table.setColumnOrder(order)
    setAnnouncement(`${columnLabel(column)} moved to position ${index + 1} of ${order.length}.`)
  }

  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" />}>
        <Icon name="eye" data-icon="inline-start" />
        Columns
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 gap-2 p-2">
        <PopoverTitle className="sr-only">Activity columns</PopoverTitle>
        <DragDropProvider
          onDragEnd={({ canceled, operation: { source } }) => {
            if (!canceled && isSortable(source)) {
              move(source.initialIndex, source.index)
            }
          }}
        >
          <ul className="max-h-80 overflow-y-auto">
            {columns.map((column, index) => {
              return (
                <ActivityColumnOption
                  key={column.id}
                  column={column}
                  index={index}
                  checkboxId={`${instance}-${column.id}`}
                  required={visibleCount === 1 && column.getIsVisible()}
                  onMove={(target) => move(index, target)}
                  onHideSorted={() => table.resetSorting()}
                />
              )
            })}
          </ul>
        </DragDropProvider>
        <div className="border-t pt-1">
          <Button
            variant="ghost"
            size="sm"
            className="w-full cursor-pointer justify-start font-normal"
            onClick={onReset}
          >
            Reset columns
          </Button>
        </div>
        <span className="sr-only" aria-live="polite">
          {announcement}
        </span>
      </PopoverContent>
    </Popover>
  )
}

type ActivityColumn = ReturnType<WorkspaceActivityTableInstance['getAllLeafColumns']>[number]

function columnLabel(column: ActivityColumn) {
  const { header } = column.columnDef

  return typeof header === 'string' ? header : column.id
}

function ActivityColumnOption({
  column,
  index,
  checkboxId,
  required,
  onMove,
  onHideSorted,
}: {
  column: ActivityColumn
  index: number
  checkboxId: string
  required: boolean
  onMove: (index: number) => void
  onHideSorted: () => void
}) {
  const pinned = column.id === 'client'
  const { ref, handleRef, isDragSource } = useSortable({ id: column.id, index, disabled: pinned })
  const label = columnLabel(column)

  return (
    <li
      ref={pinned ? undefined : ref}
      data-dragging={isDragSource || undefined}
      className="relative flex items-center rounded-md hover:bg-muted/70 data-dragging:z-10 data-dragging:bg-muted data-dragging:shadow-md"
    >
      {pinned ? (
        <span className="size-8 shrink-0" aria-hidden="true" />
      ) : (
        <Button
          ref={handleRef}
          variant="ghost"
          size="icon-sm"
          className="touch-none cursor-grab text-muted-foreground active:cursor-grabbing"
          aria-label={`Reorder ${label}`}
          aria-keyshortcuts="ArrowUp ArrowDown"
          title="Drag or use the up and down arrow keys"
          onKeyDown={(event) => {
            if (!isDragSource && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
              event.preventDefault()
              onMove(index + (event.key === 'ArrowUp' ? -1 : 1))
            }
          }}
        >
          <Icon name="gripVertical" />
        </Button>
      )}
      <Label
        htmlFor={checkboxId}
        data-disabled={required || undefined}
        title={required ? 'Keep at least one column visible' : undefined}
        className="min-w-0 flex-1 cursor-pointer justify-between gap-2 px-2 py-2 font-normal data-disabled:cursor-not-allowed data-disabled:text-muted-foreground"
      >
        {label}
        <Checkbox
          id={checkboxId}
          className="cursor-pointer after:inset-0 data-disabled:cursor-not-allowed data-disabled:opacity-60"
          checked={column.getIsVisible()}
          disabled={required}
          onCheckedChange={(checked) => {
            if (required) {
              return
            }

            column.toggleVisibility(checked)
            if (!checked && column.getIsSorted()) {
              onHideSorted()
            }
          }}
        />
      </Label>
    </li>
  )
}

export function ActivityColumnResize({
  label,
  onResize,
  onReset,
}: {
  label: string
  onResize: (width: number, measured: Record<string, number>) => void
  onReset: () => void
}) {
  const drag = useRef<{
    x: number
    width: number
    measured: Record<string, number>
    resizing: boolean
  }>(undefined)

  function boundedWidth(width: number) {
    return Math.max(minimumColumnWidth, Math.min(maximumColumnWidth, Math.round(width)))
  }

  function measure(element: HTMLElement) {
    const sizes: Record<string, number> = {}
    for (const header of element
      .closest('table')
      ?.querySelectorAll<HTMLElement>('[data-resize-column]') ?? []) {
      const width = header.getBoundingClientRect().width
      if (width && header.dataset.resizeColumn) {
        sizes[header.dataset.resizeColumn] = boundedWidth(width)
      }
    }

    return sizes
  }

  return (
    <button
      type="button"
      aria-label={`Resize ${label}`}
      aria-keyshortcuts="ArrowLeft ArrowRight"
      title="Drag to resize. Double-click to reset."
      className="absolute inset-y-0 right-0 z-10 w-2 touch-none cursor-col-resize outline-none after:absolute after:inset-y-2 after:right-0.5 after:w-px after:rounded after:bg-border hover:after:bg-foreground/50 focus-visible:after:bg-ring active:after:bg-primary"
      onPointerDown={(event) => {
        const heading = event.currentTarget.closest('th')
        if (event.button === 0 && heading) {
          drag.current = {
            x: event.clientX,
            width: heading.getBoundingClientRect().width,
            measured: measure(heading),
            resizing: false,
          }
          event.currentTarget.setPointerCapture(event.pointerId)
        }
      }}
      onPointerMove={(event) => {
        if (drag.current && event.currentTarget.hasPointerCapture(event.pointerId)) {
          const delta = event.clientX - drag.current.x
          if (drag.current.resizing || Math.abs(delta) >= 1) {
            drag.current.resizing = true
            onResize(boundedWidth(drag.current.width + delta), drag.current.measured)
          }
        }
      }}
      onLostPointerCapture={() => {
        drag.current = undefined
      }}
      onDoubleClick={onReset}
      onKeyDown={(event) => {
        const width = event.currentTarget.closest('th')?.getBoundingClientRect().width
        if (width && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
          event.preventDefault()
          const delta = (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 32 : 8)
          onResize(boundedWidth(width + delta), measure(event.currentTarget))
        }
      }}
    />
  )
}
