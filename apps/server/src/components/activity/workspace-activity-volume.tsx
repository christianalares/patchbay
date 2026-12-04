import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'

export const activityBucketDuration = 10 * 60 * 1000
const bucketCount = 12

const minutes = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
})
const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' })

export function activityBucketStart(at: number) {
  return Math.floor(at / activityBucketDuration) * activityBucketDuration
}

export function activityWindow(latestAt: number) {
  const end = activityBucketStart(latestAt) + activityBucketDuration

  return { start: end - bucketCount * activityBucketDuration, end }
}

export function activityTimeRange(start: number) {
  return `${minutes.format(start)}–${minutes.format(start + activityBucketDuration)} UTC`
}

export function WorkspaceCallVolume({
  calls,
  range,
  selected,
  onSelect,
}: {
  calls: { at: number }[]
  range: ReturnType<typeof activityWindow>
  selected: number | undefined
  onSelect: (start: number | undefined) => void
}) {
  const { start, end } = range
  const buckets = Array.from({ length: bucketCount }, (_, index) => {
    const bucket = start + index * activityBucketDuration
    const count = calls.filter((call) => activityBucketStart(call.at) === bucket).length

    return { bucket, count }
  })
  const scale = Math.max(1, ...buckets.map(({ count }) => count))

  return (
    <Card size="sm" className="gap-3 border shadow-none ring-0">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} id="workspace-call-volume">
          Call volume
        </CardTitle>
        <CardDescription className="text-xs">
          {day.formatRange(start, end - 1)} · Loaded calls · {activityBucketDuration / 60_000} min
          per bar
        </CardDescription>
      </CardHeader>
      <CardContent>
        <section
          aria-labelledby="workspace-call-volume"
          className="grid h-16 grid-cols-12 gap-1 border-b @2xl:gap-2"
        >
          {buckets.map(({ bucket, count }) => {
            const label = `${activityTimeRange(bucket)} · ${count} ${count === 1 ? 'call' : 'calls'}`

            return (
              <Tooltip key={bucket}>
                <TooltipTrigger
                  aria-label={label}
                  aria-pressed={selected === bucket}
                  onClick={() => onSelect(selected === bucket ? undefined : bucket)}
                  className="group flex items-end rounded-t-sm outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-brand/10"
                >
                  <span
                    aria-hidden="true"
                    className="min-h-0.5 w-full rounded-t-sm bg-brand/40 group-hover:bg-brand/65 group-aria-pressed:bg-brand"
                    style={{ height: `${(count / scale) * 100}%` }}
                  />
                </TooltipTrigger>
                <TooltipContent>{label}</TooltipContent>
              </Tooltip>
            )
          })}
        </section>
        <div aria-hidden="true" className="mt-1.5 grid grid-cols-3 text-xs text-muted-foreground">
          <span>{minutes.format(start)}</span>
          <span className="text-center">{minutes.format((start + end) / 2)}</span>
          <span className="text-right">{minutes.format(end)} UTC</span>
        </div>
      </CardContent>
    </Card>
  )
}
