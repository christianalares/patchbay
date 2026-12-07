import { useForm } from '@tanstack/react-form'
import type { ReactNode } from 'react'
import { inputValidators } from '../../server-fns'
import { FieldError, FieldGroup } from '../ui/field'
import { OwnerInput } from './owner-input'

const schema = inputValidators.consumer.renamePersonalAuthorization.pick({ label: true })
type FormInput = typeof schema._input

export function ClientNameForm({
  id,
  name,
  disabled,
  error,
  action,
  onSubmit,
}: {
  id: string
  name: string
  disabled: boolean
  error: string | undefined
  action?: ReactNode
  onSubmit: (input: FormInput) => void
}) {
  const defaultValues: FormInput = { label: name }
  const form = useForm({
    defaultValues,
    validators: { onSubmit: schema },
    onSubmit: ({ value }) => onSubmit(value),
  })

  return (
    <form
      id={id}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (!disabled) {
          void form.handleSubmit()
        }
      }}
    >
      <FieldGroup>
        <form.Field name="label">
          {(field) => {
            return (
              <OwnerInput
                id={`${id}-name`}
                label="Client name"
                value={field.state.value}
                onChange={field.handleChange}
                onBlur={field.handleBlur}
                errors={field.state.meta.errors}
                pending={disabled}
                action={action}
              />
            )
          }}
        </form.Field>
        {error && <FieldError>{error}</FieldError>}
      </FieldGroup>
    </form>
  )
}
