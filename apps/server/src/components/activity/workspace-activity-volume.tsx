import { type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import type { WorkspaceActivityRow } from './workspace-activity-columns'
import type {
  ActivityHistogramScale,
  ActivityRange,
  ActivityTimeSelection,
} from './workspace-activity-preferences'
import { ActivityRangePicker } from './workspace-activity-range-picker'

const intervals = [
  1_000, 5_000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000, 900_000, 1_800_000,
  3_600_000, 10_800_000, 21_600_000, 43_200_000, 86_400_000, 604_800_000,
]
const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' })
const time = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
})
const seconds = new Intl.DateTimeFormat('en-GB', { timeStyle: 'medium', timeZone: 'UTC' })
const fullTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'medium',
  timeZone: 'UTC',
})

const plotLayer = 'absolute inset-0 grid origin-bottom-left gap-px sm:gap-0.5'
const outcomeStyles = {
  Completed: { fill: 'bg-muted-foreground/65', count: 'text-popover-foreground' },
  Failed: { fill: 'bg-destructive', count: 'text-destructive' },
  'Outcome unknown': { fill: 'bg-warning', count: 'text-warning' },
} as const satisfies Record<WorkspaceActivityRow['outcome'], { fill: string; count: string }>
const outcomes = Object.keys(outcomeStyles) as (keyof typeof outcomeStyles)[]
type Bucket = ActivityRange & {
  count: number
  counts: Record<WorkspaceActivityRow['outcome'], number>
}

function histogram(
  calls: Pick<WorkspaceActivityRow, 'at' | 'outcome'>[],
  range: ActivityRange,
  width: number,
  histogramScale: ActivityHistogramScale | undefined,
) {
  const { start, end } = range
  const duration = end - start
  const targetBars = Math.max(12, Math.min(96, Math.floor(width / 15)))
  const suggestedInterval =
    intervals.find((candidate) => duration / candidate <= targetBars) ??
    Math.ceil(duration / targetBars)
  const interval = Math.max(histogramScale?.interval ?? suggestedInterval, Math.ceil(duration / 96))
  const origin = start - (start % interval)
  const buckets = Array.from(
    { length: Math.ceil((end - origin) / interval) },
    (_, index): Bucket => {
      const bucket = origin + index * interval

      return {
        start: Math.max(bucket, start),
        end: Math.min(bucket + interval, end),
        count: 0,
        counts: { Completed: 0, Failed: 0, 'Outcome unknown': 0 },
      }
    },
  )
  for (const call of calls) {
    if (call.at >= start && call.at < end) {
      const bucket = buckets[Math.floor((call.at - origin) / interval)]
      if (bucket) {
        bucket.count++
        bucket.counts[call.outcome]++
      }
    }
  }

  return {
    range,
    origin,
    interval,
    buckets,
    scale: Math.max(5, histogramScale?.ceiling ?? 0, ...buckets.map(({ count }) => count)),
    gridTemplateColumns: buckets
      .map((bucket) => `minmax(0, ${bucket.end - bucket.start}fr)`)
      .join(' '),
  }
}

function ActivityBar({ bucket, scale }: { bucket: Bucket; scale: number }) {
  return (
    <span
      aria-hidden="true"
      className="flex w-full flex-col-reverse self-end overflow-hidden rounded-t-[2px] group-hover/bin:brightness-125"
      style={{ height: `${(bucket.count / scale) * 100}%` }}
    >
      {outcomes.map((outcome) => {
        return bucket.counts[outcome] ? (
          <span
            key={outcome}
            className={outcomeStyles[outcome].fill}
            style={{ flex: bucket.counts[outcome] }}
          />
        ) : null
      })}
    </span>
  )
}

function ActivityBucketTooltip({ bucket, label }: { bucket: Bucket; label: string }) {
  return (
    <TooltipContent
      showArrow={false}
      sideOffset={8}
      className="max-w-[calc(100vw-2rem)] flex-col items-stretch gap-2 rounded-lg border bg-popover px-3 py-2.5 text-popover-foreground shadow-md"
    >
      <p className="font-medium tabular-nums">{label}</p>
      <dl className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 border-t pt-2">
        {outcomes.map((outcome) => {
          const count = bucket.counts[outcome]
          const colors = outcomeStyles[outcome]

          return (
            <div key={outcome} className="contents">
              <dt className="flex items-center gap-2 text-muted-foreground">
                <span aria-hidden="true" className={`size-2 rounded-xs ${colors.fill}`} />
                {outcome}
              </dt>
              <dd
                className={`text-right font-medium tabular-nums ${count ? colors.count : 'text-muted-foreground'}`}
              >
                {count}
              </dd>
            </div>
          )
        })}
      </dl>
    </TooltipContent>
  )
}

function project(range: ActivityRange, viewport: ActivityRange) {
  const duration = viewport.end - viewport.start

  return `translateX(${((range.start - viewport.start) / duration) * 100}%) scaleX(${(range.end - range.start) / duration})`
}

function histogramKeyframes(from: ActivityRange, to: ActivityRange) {
  const overlapStart = Math.max(from.start, to.start)
  const overlapEnd = Math.min(from.end, to.end)
  if (overlapStart >= overlapEnd) {
    return {
      incoming: [{ opacity: 0 }, { opacity: 1 }],
      outgoing: [{ opacity: 1 }, { opacity: 0 }],
    }
  }

  const anchor = (overlapStart + overlapEnd) / 2
  const fromDuration = from.end - from.start
  const toDuration = to.end - to.start
  const fromPosition = (anchor - from.start) / fromDuration
  const toPosition = (anchor - to.start) / toDuration
  const incoming: Keyframe[] = []
  const outgoing: Keyframe[] = []

  // Sample the same time viewport for both layers so their bars move together.
  for (let step = 0; step <= 16; step++) {
    const offset = step / 16
    const duration = fromDuration * (toDuration / fromDuration) ** offset
    const start = anchor - duration * (fromPosition + (toPosition - fromPosition) * offset)
    const viewport = { start, end: start + duration }
    incoming.push({ offset, transform: project(to, viewport), opacity: offset })
    outgoing.push({ offset, transform: project(from, viewport), opacity: 1 - offset })
  }

  return { incoming, outgoing }
}

function useHistogramTransition(key: string, frame: ReturnType<typeof histogram>) {
  const currentLayer = useRef<HTMLDivElement>(null)
  const previousLayer = useRef<HTMLDivElement>(null)
  const last = useRef<{ key: string; frame: typeof frame }>(undefined)
  const [transition, setTransition] = useState<{ from: typeof frame; to: ActivityRange }>()

  useLayoutEffect(() => {
    const previous = last.current
    last.current = { key, frame }
    if (!previous || previous.key === key) {
      return
    }

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setTransition(undefined)
      return
    }

    setTransition({ from: previous.frame, to: frame.range })
  }, [key, frame])

  useLayoutEffect(() => {
    if (!transition || !currentLayer.current || !previousLayer.current) {
      return
    }

    const frames = histogramKeyframes(transition.from.range, transition.to)
    const options: KeyframeAnimationOptions = {
      duration: 360,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'both',
    }
    const incoming = currentLayer.current.animate(frames.incoming, options)
    const outgoing = previousLayer.current.animate(frames.outgoing, options)
    incoming.onfinish = () => {
      setTransition((current) => (current === transition ? undefined : current))
    }

    return () => {
      incoming.cancel()
      outgoing.cancel()
    }
  }, [transition])

  return { currentLayer, previousLayer, previous: transition?.from }
}

export function WorkspaceCallVolume({
  calls,
  range,
  selection,
  onSelect,
}: {
  calls: Pick<WorkspaceActivityRow, 'at' | 'outcome'>[]
  range: ActivityRange
  selection: ActivityTimeSelection
  onSelect: (selection: ActivityTimeSelection) => void
}) {
  const plot = useRef<HTMLElement>(null)
  const drag = useRef<{ x: number; pointer: number }>(undefined)
  const [width, setWidth] = useState(720)
  const [brush, setBrush] = useState<{ start: number; end: number }>()
  const [activeBin, setActiveBin] = useState(0)

  useEffect(() => {
    const element = plot.current
    if (!element) {
      return
    }

    const observer = new ResizeObserver(([entry]) => {
      if (entry?.contentRect.width) {
        setWidth(entry.contentRect.width)
      }
    })
    observer.observe(element)

    return () => observer.disconnect()
  }, [])

  const { start, end } = range
  const duration = end - start
  const histogramScale = selection.kind === 'custom' ? selection.histogramScale : undefined
  const frame = useMemo(
    () => histogram(calls, { start, end }, width, histogramScale),
    [calls, start, end, width, histogramScale],
  )
  const { buckets, origin, interval, scale, gridTemplateColumns } = frame
  const key = selection.kind === 'custom' ? `${start}:${end}` : selection.preset
  const { currentLayer, previousLayer, previous } = useHistogramTransition(key, frame)
  const axis = duration > 24 * 60 * 60_000 ? date : duration < 10 * 60_000 ? seconds : time

  function applySelection(next: ActivityTimeSelection) {
    if (next.kind === 'custom' && next.range.start >= start && next.range.end <= end) {
      onSelect({ ...next, histogramScale: { interval, ceiling: scale } })
      return
    }

    onSelect(next)
  }

  function selectRange(start: number, end: number) {
    applySelection({ kind: 'custom', range: { start, end } })
  }

  function fraction(event: PointerEvent<HTMLElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()

    return Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width))
  }

  function finish(event: PointerEvent<HTMLElement>) {
    if (drag.current?.pointer !== event.pointerId) {
      return
    }

    const first = drag.current.x
    const last = fraction(event)
    drag.current = undefined
    setBrush(undefined)

    if (Math.abs(last - first) * width < 5) {
      const index = Math.floor((start + last * duration - origin) / interval)
      const bucket = buckets[Math.min(buckets.length - 1, index)]
      if (bucket) {
        selectRange(bucket.start, bucket.end)
      }

      return
    }

    selectRange(
      start + Math.floor(Math.min(first, last) * duration),
      start + Math.ceil(Math.max(first, last) * duration),
    )
  }

  return (
    <Card size="sm" className="gap-3 border shadow-none ring-0">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} id="workspace-call-volume">
          Call volume
        </CardTitle>
        <CardDescription className="text-xs">{date.formatRange(start, end - 1)}</CardDescription>
        <CardAction className="flex max-w-full flex-wrap items-center gap-2 @max-lg/card-header:col-span-full @max-lg/card-header:row-span-1 @max-lg/card-header:row-start-3 @max-lg/card-header:justify-self-start">
          <ActivityRangePicker range={range} selection={selection} onSelect={applySelection} />
        </CardAction>
      </CardHeader>
      <CardContent>
        <section
          ref={plot}
          aria-label="Call volume chart. Drag across the bars to zoom."
          className="relative h-20 touch-pan-y cursor-crosshair overflow-clip border-b select-none"
          onPointerDown={(event) => {
            if (event.button === 0 && event.isPrimary) {
              drag.current = { x: fraction(event), pointer: event.pointerId }
              event.currentTarget.setPointerCapture(event.pointerId)
            }
          }}
          onPointerMove={(event) => {
            if (drag.current?.pointer === event.pointerId) {
              setBrush({ start: drag.current.x, end: fraction(event) })
            }
          }}
          onPointerUp={finish}
          onLostPointerCapture={() => {
            drag.current = undefined
            setBrush(undefined)
          }}
        >
          {previous && (
            <div
              ref={previousLayer}
              aria-hidden="true"
              className={`${plotLayer} pointer-events-none`}
              style={{ gridTemplateColumns: previous.gridTemplateColumns }}
            >
              {previous.buckets.map((bucket) => {
                return <ActivityBar key={bucket.start} bucket={bucket} scale={previous.scale} />
              })}
            </div>
          )}
          <div ref={currentLayer} className={plotLayer} style={{ gridTemplateColumns }}>
            {buckets.map((bucket, index) => {
              const label = `${fullTime.formatRange(bucket.start, bucket.end)} UTC`
              const summary = outcomes
                .map((outcome) => `${bucket.counts[outcome]} ${outcome.toLowerCase()}`)
                .join(', ')

              return (
                <Tooltip key={bucket.start}>
                  <TooltipTrigger
                    aria-label={`${label}. ${summary}`}
                    data-activity-bin=""
                    tabIndex={index === Math.min(activeBin, buckets.length - 1) ? 0 : -1}
                    onFocus={() => setActiveBin(index)}
                    onKeyDown={(event) => {
                      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                        event.preventDefault()
                        const next = index + (event.key === 'ArrowLeft' ? -1 : 1)
                        plot.current
                          ?.querySelectorAll<HTMLButtonElement>('[data-activity-bin]')
                          [next]?.focus()
                      }
                    }}
                    onClick={(event) => {
                      if (event.detail === 0) {
                        selectRange(bucket.start, bucket.end)
                      }
                    }}
                    className="group/bin flex cursor-crosshair items-end rounded-t-[2px] outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ActivityBar bucket={bucket} scale={scale} />
                  </TooltipTrigger>
                  <ActivityBucketTooltip bucket={bucket} label={label} />
                </Tooltip>
              )
            })}
          </div>
          {brush && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 border-x border-ring bg-foreground/10"
              style={{
                left: `${Math.min(brush.start, brush.end) * 100}%`,
                width: `${Math.abs(brush.end - brush.start) * 100}%`,
              }}
            />
          )}
        </section>
        <div aria-hidden="true" className="mt-1.5 grid grid-cols-3 text-xs text-muted-foreground">
          <span>{axis.format(start)}</span>
          <span className="text-center">{axis.format((start + end) / 2)}</span>
          <span className="text-right">{axis.format(end)} UTC</span>
        </div>
      </CardContent>
    </Card>
  )
}
