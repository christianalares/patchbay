import { useForm } from '@tanstack/react-form'
import { ClientOnly } from '@tanstack/react-router'
import { inputValidators } from '../../server-fns'
import { FieldError } from '../ui/field'
import { OwnerInput } from './owner-input'

export function AccountInvitationForm({
  id,
  pending,
  error,
  onSubmit,
}: {
  id: string
  pending: boolean
  error: string | undefined
  onSubmit: (input: typeof inputValidators.identity.inviteAccount._input) => void
}) {
  const form = useForm({
    defaultValues: { email: '' },
    validators: { onSubmit: inputValidators.identity.inviteAccount },
    onSubmit: ({ value }) => onSubmit(value),
  })
  return (
    <ClientOnly fallback={<p role="status">Loading invitation form…</p>}>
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
        <form.Field name="email">
          {(field) => {
            return (
              <OwnerInput
                id="account-invitation-email"
                type="email"
                label="Recipient’s primary GitHub email"
                value={field.state.value}
                onChange={field.handleChange}
                onBlur={field.handleBlur}
                errors={field.state.meta.errors}
                pending={pending}
              />
            )
          }}
        </form.Field>
        {error && <FieldError>{error}</FieldError>}
      </form>
    </ClientOnly>
  )
}
