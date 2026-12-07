import { useForm } from '@tanstack/react-form'
import type { QueryOutput } from '../../queries'
import { inputValidators } from '../../server-fns'
import { Checkbox } from '../ui/checkbox'
import { Field, FieldError, FieldLabel } from '../ui/field'

const validator = inputValidators.consumer.saveClientGrant.pick({ changes: true })
type GrantChanges = typeof validator._input
type Connection = QueryOutput['consumer']['clientGrantEditor']['connections'][number]

export function ClientGrantForm({
  id,
  connection,
  selected,
  pending,
  error,
  selectionError,
  onSubmit,
}: {
  id: string
  connection: Connection
  selected: string[]
  pending: boolean
  error: string | undefined
  selectionError: string | undefined
  onSubmit: (input: GrantChanges) => void
}) {
  const defaultValues: GrantChanges = { changes: {} }
  const form = useForm({
    defaultValues,
    validators: { onSubmit: validator },
    onSubmit: ({ value }) => onSubmit(value),
  })
  const selectedIds = new Set(selected)

  return (
    <form
      id={id}
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()

        if (!pending) {
          const current = form.getFieldValue('changes')
          const visible = new Set(connection.tools.map(({ id }) => id))
          const changes = Object.entries(current).filter(([id]) => visible.has(id))
          if (changes.length !== Object.keys(current).length) {
            form.setFieldValue('changes', Object.fromEntries(changes))
          }

          void form.handleSubmit()
        }
      }}
    >
      <form.Field name="changes">
        {(field) => {
          const errors = field.state.meta.errors
          const invalid = !!selectionError || errors.length > 0

          return (
            <fieldset
              aria-invalid={invalid || undefined}
              aria-describedby={invalid ? `${id}-error` : undefined}
              className="rounded-lg border px-3 pb-2"
            >
              <legend className="px-1 text-sm font-medium">{connection.name}</legend>
              {connection.tools.map((tool) => {
                const initial = selectedIds.has(tool.id)
                const toolId = `${id}-${tool.id}`

                return (
                  <Field key={tool.id} orientation="horizontal" className="gap-2 py-1">
                    <Checkbox
                      id={toolId}
                      checked={field.state.value[tool.id]?.selected ?? initial}
                      disabled={pending}
                      onCheckedChange={(selected) => {
                        field.handleChange((current) => {
                          const changes = { ...current }

                          if (selected === initial) {
                            delete changes[tool.id]
                          } else {
                            changes[tool.id] = selected
                              ? { selected: true, revision: tool.revision }
                              : { selected: false }
                          }

                          return changes
                        })
                      }}
                    />
                    <FieldLabel htmlFor={toolId} className="wrap-anywhere font-mono">
                      {tool.name}
                    </FieldLabel>
                  </Field>
                )
              })}
              <FieldError id={`${id}-error`} errors={errors}>
                {selectionError}
              </FieldError>
            </fieldset>
          )
        }}
      </form.Field>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}
