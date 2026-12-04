import { useState } from 'react'
import { ActivityRangeForm } from '../forms/activity-range-form'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../ui/popover'
import {
  type ActivityRange,
  type ActivityTimeSelection,
  activityPresets,
  defaultActivityTime,
  getActivityPreset,
} from './workspace-activity-preferences'

const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' })
const time = new Intl.DateTimeFormat('en-GB', { timeStyle: 'medium', timeZone: 'UTC' })
const dateTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'medium',
  timeZone: 'UTC',
})

function rangeLabel({ start, end }: ActivityRange) {
  const day = date.format(start)
  if (day === date.format(end)) {
    return `${day} · ${time.format(start)} – ${time.format(end)} UTC`
  }

  return `${dateTime.format(start)} – ${dateTime.format(end)} UTC`
}

export function ActivityRangePicker({
  range,
  selection,
  onSelect,
}: {
  range: ActivityRange
  selection: ActivityTimeSelection
  onSelect: (selection: ActivityTimeSelection) => void
}) {
  const [editingRange, setEditingRange] = useState<ActivityRange | null>(null)

  function apply(next: ActivityTimeSelection) {
    onSelect(next)
    setEditingRange(null)
  }

  return (
    <>
      {(selection.kind === 'custom' || selection.preset !== defaultActivityTime.preset) && (
        <Button
          variant="ghost"
          size="sm"
          className="cursor-pointer"
          onClick={() => apply(defaultActivityTime)}
        >
          Reset to default
        </Button>
      )}
      <Popover
        open={editingRange !== null}
        onOpenChange={(open) => setEditingRange(open ? range : null)}
      >
        <PopoverTrigger
          render={
            <Button
              variant="outline"
              size="sm"
              className="h-auto min-h-8 max-w-full cursor-pointer py-1 text-left whitespace-normal"
            />
          }
        >
          <Icon name="clock" data-icon="inline-start" />
          {selection.kind === 'custom'
            ? rangeLabel(selection.range)
            : `Last ${getActivityPreset(selection.preset).label}`}
        </PopoverTrigger>
        <PopoverContent align="end" className="w-76 max-w-[calc(100vw-2rem)] gap-3">
          <PopoverTitle>Quick range</PopoverTitle>
          <div className="grid grid-cols-3 gap-2">
            {activityPresets.map(({ id, label }) => {
              const selected = selection.kind === 'preset' && selection.preset === id

              return (
                <Button
                  key={id}
                  variant={selected ? 'secondary' : 'outline'}
                  size="sm"
                  className="cursor-pointer"
                  aria-pressed={selected}
                  onClick={() => apply({ kind: 'preset', preset: id })}
                >
                  {label}
                </Button>
              )
            })}
          </div>
          {editingRange && (
            <ActivityRangeForm
              range={editingRange}
              onApply={(range) => apply({ kind: 'custom', range })}
            />
          )}
        </PopoverContent>
      </Popover>
    </>
  )
}
