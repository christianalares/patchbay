import { useForm } from '@tanstack/react-form'
import { useId } from 'react'
import { type ActivityRange, activityRangeSchema } from '../activity/workspace-activity-preferences'
import { Button } from '../ui/button'
import { Field, FieldError, FieldLabel } from '../ui/field'
import { Input } from '../ui/input'

const endpoints = [
  { name: 'start', label: 'From (UTC)' },
  { name: 'end', label: 'To (UTC)' },
] as const

function parseRange(values: { start: string; end: string }) {
  return activityRangeSchema.safeParse({
    start: Date.parse(`${values.start}Z`),
    end: Date.parse(`${values.end}Z`),
  })
}

export function ActivityRangeForm({
  range,
  onApply,
}: {
  range: ActivityRange
  onApply: (range: ActivityRange) => void
}) {
  const id = useId()
  const form = useForm({
    defaultValues: {
      start: new Date(range.start).toISOString().slice(0, -1),
      end: new Date(range.end).toISOString().slice(0, -1),
    },
    validators: {
      onSubmit: ({ value }) => {
        if (!value.start || !value.end) {
          return 'Enter both dates and times.'
        }
        if (!parseRange(value).success) {
          return 'The end must be after the start.'
        }
      },
    },
    onSubmit: ({ value }) => {
      const parsed = parseRange(value)
      if (parsed.success) {
        onApply(parsed.data)
      }
    },
  })

  return (
    <form
      className="space-y-3 border-t pt-3"
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
    >
      <p className="font-medium">Custom range</p>
      {endpoints.map(({ name, label }) => {
        const input = `${id}-${name}`

        return (
          <form.Field key={name} name={name}>
            {(field) => {
              return (
                <Field className="gap-1.5">
                  <FieldLabel htmlFor={input}>{label}</FieldLabel>
                  <Input
                    id={input}
                    name={name}
                    type="datetime-local"
                    step="any"
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    onBlur={field.handleBlur}
                  />
                </Field>
              )
            }}
          </form.Field>
        )
      })}
      <form.Subscribe selector={(state) => state.errorMap.onSubmit}>
        {(error) => <FieldError>{error}</FieldError>}
      </form.Subscribe>
      <Button type="submit" size="sm" className="w-full cursor-pointer">
        Apply range
      </Button>
    </form>
  )
}
