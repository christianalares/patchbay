import { botTokenLifetimeSchema } from '@patchbay/contracts'
import { useForm } from '@tanstack/react-form'
import { ClientOnly } from '@tanstack/react-router'
import { inputValidators } from '../../server-fns'
import { Field, FieldError, FieldGroup, FieldLabel } from '../ui/field'
import { RadioGroup, RadioGroupItem } from '../ui/radio-group'
import { OwnerInput } from './owner-input'

const validator = inputValidators.bots.issue
  .omit({ botId: true })
  .extend({ lifetime: botTokenLifetimeSchema })
const lifetimes = [
  ['7', '7 days'],
  ['30', '30 days'],
  ['90', '90 days'],
  ['never', 'Never'],
] as const

export function BotTokenForm({
  id,
  existingName,
  pending,
  error,
  onSubmit,
}: {
  id: string
  existingName?: string
  pending: boolean
  error: string | undefined
  onSubmit: (input: typeof validator._input) => void
}) {
  const defaults: typeof validator._output = {
    name: existingName ?? '',
    lifetime: '30',
  }
  const form = useForm({
    defaultValues: defaults,
    validators: { onSubmit: validator },
    onSubmit: ({ value }) => onSubmit(value),
  })

  return (
    <ClientOnly fallback={<p role="status">Loading token form…</p>}>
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
          {existingName === undefined && (
            <form.Field name="name">
              {(field) => {
                return (
                  <OwnerInput
                    id={`${id}-name`}
                    label="Token name"
                    value={field.state.value}
                    onChange={field.handleChange}
                    onBlur={field.handleBlur}
                    errors={field.state.meta.errors}
                    pending={pending}
                  />
                )
              }}
            </form.Field>
          )}
          <form.Field name="lifetime">
            {(field) => {
              return (
                <Field>
                  <p id={`${id}-lifetime`} className="text-sm font-medium">
                    Expires after
                  </p>
                  <RadioGroup
                    aria-labelledby={`${id}-lifetime`}
                    value={field.state.value}
                    onValueChange={(value) => {
                      const parsed = botTokenLifetimeSchema.safeParse(value)
                      if (parsed.success) {
                        field.handleChange(parsed.data)
                      }
                    }}
                    disabled={pending}
                    className="grid grid-cols-2 gap-2 sm:grid-cols-4"
                  >
                    {lifetimes.map(([value, label]) => {
                      return (
                        <Field
                          key={value}
                          orientation="horizontal"
                          className="rounded-md border p-3"
                        >
                          <RadioGroupItem
                            id={`${id}-${value}`}
                            value={value}
                            aria-describedby={value === 'never' ? `${id}-never-help` : undefined}
                          />
                          <FieldLabel htmlFor={`${id}-${value}`}>{label}</FieldLabel>
                        </Field>
                      )
                    })}
                  </RadioGroup>
                  <p id={`${id}-never-help`} className="text-sm text-muted-foreground">
                    A token set to Never stays active until it is revoked.
                  </p>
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
