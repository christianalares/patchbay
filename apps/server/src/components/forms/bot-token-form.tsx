import { botTokenLifetimeSchema } from '@patchbay/contracts'
import { useForm } from '@tanstack/react-form'
import { ClientOnly } from '@tanstack/react-router'
import { inputValidators } from '../../server-fns'
import { Field, FieldError, FieldGroup } from '../ui/field'
import { RadioGroup } from '../ui/radio-group'
import { OwnerInput } from './owner-input'
import { RadioChoiceCard } from './radio-choice-card'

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
                    className="grid grid-cols-2 gap-2"
                  >
                    {lifetimes.map(([value, label]) => {
                      return (
                        <RadioChoiceCard
                          key={value}
                          id={`${id}-${value}`}
                          value={value}
                          label={label}
                          aria-describedby={value === 'never' ? `${id}-never-help` : undefined}
                        />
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
