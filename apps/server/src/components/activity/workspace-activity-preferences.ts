import { useEffect, useState } from 'react'
import { z } from 'zod'

const minute = 60_000
export const activityPresets = [
  { id: '5m', label: '5 min', duration: 5 * minute },
  { id: '15m', label: '15 min', duration: 15 * minute },
  { id: '30m', label: '30 min', duration: 30 * minute },
  { id: '1h', label: '1 hour', duration: 60 * minute },
  { id: '3h', label: '3 hours', duration: 180 * minute },
  { id: '6h', label: '6 hours', duration: 360 * minute },
  { id: '1d', label: '1 day', duration: 1_440 * minute },
  { id: '7d', label: '7 days', duration: 10_080 * minute },
  { id: '30d', label: '30 days', duration: 43_200 * minute },
] as const

const timestamp = z.number().int().min(0).max(8.64e15)
export const activityRangeSchema = z
  .object({ start: timestamp, end: timestamp })
  .refine(({ start, end }) => end > start)
export type ActivityRange = z.infer<typeof activityRangeSchema>
const presetSchema = z.enum(activityPresets.map(({ id }) => id))
const histogramScaleSchema = z.object({
  interval: z.number().int().positive(),
  ceiling: z.number().int().positive(),
})
export type ActivityHistogramScale = z.infer<typeof histogramScaleSchema>
const timeSelectionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('preset'), preset: presetSchema }),
  z.object({
    kind: z.literal('custom'),
    range: activityRangeSchema,
    histogramScale: histogramScaleSchema.optional().catch(undefined),
  }),
])
export type ActivityTimeSelection = z.infer<typeof timeSelectionSchema>
export const defaultActivityTime = { kind: 'preset', preset: '3h' } satisfies ActivityTimeSelection

export function getActivityPreset(id: z.infer<typeof presetSchema>) {
  return activityPresets.find((preset) => preset.id === id) ?? activityPresets[4]
}
export const activityOutcomeFilter = z.enum(['all', 'Completed', 'Failed', 'Outcome unknown'])

export const minimumColumnWidth = 72
export const maximumColumnWidth = 4096
const tableSchema = z.object({
  columnOrder: z.array(z.string()),
  columnVisibility: z.record(z.string(), z.boolean()),
  columnSizing: z.record(z.string(), z.number().min(minimumColumnWidth).max(maximumColumnWidth)),
  lastResizedColumn: z.string().nullable().catch(null),
  sorting: z.array(z.object({ id: z.string(), desc: z.boolean() })).max(1),
})
export type ActivityTablePreferences = z.infer<typeof tableSchema>
export const defaultActivityTable: ActivityTablePreferences = {
  columnOrder: [],
  columnVisibility: {
    actor: false,
    clientIpAddress: false,
    clientUserAgent: false,
    durationMs: false,
    code: false,
  },
  columnSizing: {},
  lastResizedColumn: null,
  sorting: [{ id: 'at', desc: true }],
}

const viewSchema = z
  .object({
    search: z.string().max(512).catch(''),
    workspaceId: z.string().nullable().catch(null),
    outcome: activityOutcomeFilter.catch('all'),
    timeSelection: timeSelectionSchema.optional().catch(undefined),
    preset: presetSchema.optional().catch(undefined),
    zoom: activityRangeSchema.optional().catch(undefined),
    table: tableSchema.catch(defaultActivityTable),
  })
  .transform(({ timeSelection, preset, zoom, ...view }) => ({
    ...view,
    timeSelection:
      timeSelection ??
      (zoom
        ? { kind: 'custom' as const, range: zoom }
        : { ...defaultActivityTime, preset: preset ?? defaultActivityTime.preset }),
  }))
type ActivityView = z.infer<typeof viewSchema>
const defaultView = viewSchema.parse({})

export function useActivityPreferences(profileId: string) {
  const key = `patchbay.workspace-activity.view.v1.${profileId}`
  const [stored, setStored] = useState<{ key: string; view: ActivityView }>()
  const view = stored?.key === key ? stored.view : defaultView

  useEffect(() => {
    try {
      const raw = localStorage.getItem(key)
      const parsed = raw ? viewSchema.safeParse(JSON.parse(raw)) : undefined
      setStored({ key, view: parsed?.success ? parsed.data : defaultView })
    } catch {
      setStored({ key, view: defaultView })
    }
  }, [key])

  useEffect(() => {
    if (stored?.key !== key) {
      return
    }

    try {
      localStorage.setItem(key, JSON.stringify(stored.view))
    } catch {
      // The view remains usable when storage is disabled or full.
    }
  }, [key, stored])

  function update(patch: Partial<ActivityView>) {
    setStored((current) => ({
      key,
      view: { ...(current?.key === key ? current.view : defaultView), ...patch },
    }))
  }

  function updateTable(next: (table: ActivityTablePreferences) => ActivityTablePreferences) {
    setStored((current) => {
      const currentView = current?.key === key ? current.view : defaultView

      return { key, view: { ...currentView, table: next(currentView.table) } }
    })
  }

  return { view, update, updateTable, ready: stored?.key === key }
}
