import { useForm } from '@tanstack/react-form'
import type { QueryOutput } from '../../queries'
import { inputValidators } from '../../server-fns'
import { ProviderLogo } from '../provider-logo'
import { Button } from '../ui/button'
import { FieldError } from '../ui/field'
import { ToolSelectionCheckbox, ToolSelectionList } from './tool-selection-list'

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
  onSelectionChange,
}: {
  id: string
  connection: Connection
  selected: string[]
  pending: boolean
  error: string | undefined
  selectionError: string | undefined
  onSubmit: (input: GrantChanges) => void
  onSelectionChange?: ((selectedIds: string[]) => void) | undefined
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
          const draft = field.state.value
          const errors = field.state.meta.errors
          const invalid = !!selectionError || errors.length > 0
          const selectedCount = connection.tools.filter(({ id }) => {
            return draft[id]?.selected ?? selectedIds.has(id)
          }).length
          const allSelected = selectedCount === connection.tools.length

          function setTools(tools: Connection['tools'], selected: boolean) {
            const changes = { ...form.getFieldValue('changes') }
            for (const { id, revision } of tools) {
              if (selected === selectedIds.has(id)) {
                delete changes[id]
              } else {
                changes[id] = selected ? { selected: true, revision } : { selected: false }
              }
            }
            field.handleChange(changes)
            onSelectionChange?.(
              connection.tools
                .filter(({ id }) => changes[id]?.selected ?? selectedIds.has(id))
                .map(({ id }) => id),
            )
          }

          return (
            <fieldset
              aria-invalid={invalid || undefined}
              aria-describedby={invalid ? `${id}-error` : undefined}
              className="min-w-0 space-y-3"
            >
              <legend className="text-sm font-semibold">
                <span className="flex items-center gap-2">
                  <ProviderLogo
                    providerId={connection.bundledProviderId ?? undefined}
                    name={connection.name}
                    className="size-8 rounded-md [&>img]:size-5 [&>svg]:size-4"
                  />
                  <span className="wrap-anywhere">{connection.name}</span>
                </span>
              </legend>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p role="status" className="text-sm text-muted-foreground">
                  {selectedCount} of {connection.tools.length} tools selected
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending || !connection.tools.length}
                  onClick={() => setTools(connection.tools, !allSelected)}
                >
                  {allSelected ? 'Clear current selection' : 'Select all current tools'}
                </Button>
              </div>
              <ToolSelectionList
                tools={connection.tools}
                scrollable
                renderTool={(tool) => {
                  return (
                    <ToolSelectionCheckbox
                      id={`${id}-${tool.id}`}
                      name={tool.name}
                      checked={draft[tool.id]?.selected ?? selectedIds.has(tool.id)}
                      disabled={pending}
                      onChange={(selected) => setTools([tool], selected)}
                    />
                  )
                }}
              />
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
