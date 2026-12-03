import { useForm } from '@tanstack/react-form'
import { ClientOnly } from '@tanstack/react-router'
import { z } from 'zod'
import { inputValidators } from '../../server-fns'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '../ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import type { WorkspaceChoice } from '../workspaces/workspace-directory'
import { OwnerInput } from './owner-input'

const validator = inputValidators.bots.update
  .omit({ botId: true })
  .extend({ workspaceId: z.string() })

export function BotForm({
  id,
  workspaces,
  initialName = '',
  defaultWorkspaceId,
  sourceWorkspaceId,
  pending,
  error,
  onSubmit,
}: {
  id: string
  workspaces: WorkspaceChoice[]
  initialName?: string
  defaultWorkspaceId: string | undefined
  sourceWorkspaceId?: string
  pending: boolean
  error: string | undefined
  onSubmit: (input: typeof validator._input) => void
}) {
  const items = workspaces.map((space) => ({ value: space.id, label: space.name }))
  const form = useForm({
    defaultValues: { name: initialName, workspaceId: defaultWorkspaceId ?? '' },
    validators: {
      onSubmit: validator.refine(
        ({ workspaceId }) => items.some((item) => item.value === workspaceId),
        { path: ['workspaceId'], message: 'Choose a workspace.' },
      ),
    },
    onSubmit: ({ value }) => onSubmit(value),
  })

  return (
    <ClientOnly fallback={<p role="status">Loading Bot form…</p>}>
      <form
        id={id}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          if (!pending) {
            void form.handleSubmit()
          }
        }}
      >
        <FieldGroup>
          <form.Field name="name">
            {(field) => {
              return (
                <OwnerInput
                  id={`${id}-name`}
                  label="Bot name"
                  value={field.state.value}
                  onChange={field.handleChange}
                  onBlur={field.handleBlur}
                  errors={field.state.meta.errors}
                  pending={pending}
                />
              )
            }}
          </form.Field>
          <form.Field name="workspaceId">
            {(field) => {
              const invalid = field.state.meta.errors.length > 0
              const value = items.find((item) => item.value === field.state.value)?.value ?? null
              const moving = !!sourceWorkspaceId && !!value && sourceWorkspaceId !== value

              return (
                <Field data-invalid={invalid}>
                  <FieldLabel htmlFor={`${id}-workspace`}>Workspace</FieldLabel>
                  <Select
                    items={items}
                    value={value}
                    onValueChange={(next) => field.handleChange(next ?? '')}
                    disabled={pending}
                  >
                    <SelectTrigger
                      id={`${id}-workspace`}
                      className="w-full"
                      onBlur={field.handleBlur}
                      aria-invalid={invalid}
                      aria-describedby={
                        invalid
                          ? `${id}-workspace-error`
                          : moving
                            ? `${id}-workspace-move`
                            : undefined
                      }
                    >
                      <SelectValue placeholder="Choose a workspace" />
                    </SelectTrigger>
                    <SelectContent alignItemWithTrigger={false}>
                      {items.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldError id={`${id}-workspace-error`} errors={field.state.meta.errors} />
                  {moving && (
                    <FieldDescription id={`${id}-workspace-move`}>
                      Moving revokes this Bot’s tokens and removes its tool grants. Create new
                      tokens and grant access again in the destination workspace.
                    </FieldDescription>
                  )}
                </Field>
              )
            }}
          </form.Field>
          {error && <FieldError>{error}</FieldError>}
        </FieldGroup>
      </form>
    </ClientOnly>
  )
}
