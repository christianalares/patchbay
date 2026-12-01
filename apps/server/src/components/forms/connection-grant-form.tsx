import { useForm } from '@tanstack/react-form'
import type { MutationInput } from '../../mutations'
import type { QueryOutput } from '../../queries'
import { inputValidators } from '../../server-fns'
import { ConnectionGrantMode, ConnectionGrantToolSelections } from './connection-grant-fields'

type Matrix = QueryOutput['memberConnectionGrants']['matrix']
type SaveInput = Omit<MutationInput['memberConnectionGrants']['save'], 'memberId'>
const validator = inputValidators.memberConnectionGrants.save.omit({
  memberId: true,
})

function grantSubmission(draft: SaveInput): SaveInput {
  return draft.mode === 'selected' ? draft : { ...draft, changes: [] }
}

export function ConnectionGrantForm({
  id,
  defaults,
  grant,
  tools,
  toolClassification,
  pending,
  error,
  onSave,
}: {
  id: string
  defaults: SaveInput
  grant: Matrix['members'][number]['grant']
  tools: Matrix['tools']
  toolClassification: boolean
  pending: boolean
  error: string | undefined
  onSave: (input: SaveInput) => void
}) {
  const form = useForm({
    defaultValues: defaults,
    validators: {
      onSubmit: ({ value }) => {
        return validator.safeParse(grantSubmission(value)).success
          ? undefined
          : 'Save up to 50 tool selection changes at a time.'
      },
    },
    onSubmit: ({ value }) => onSave(grantSubmission(value)),
  })

  return (
    <form
      id={id}
      noValidate
      className="space-y-4"
      aria-describedby={error ? `${id}-error` : undefined}
      onSubmit={(event) => {
        event.preventDefault()
        if (!pending) {
          void form.handleSubmit()
        }
      }}
    >
      <form.Field name="mode">
        {(field) => {
          return (
            <ConnectionGrantMode
              id={id}
              value={field.state.value}
              pending={pending}
              invalid={field.state.meta.errors.length > 0}
              toolClassification={toolClassification}
              onChange={field.handleChange}
              onBlur={field.handleBlur}
            />
          )
        }}
      </form.Field>
      <form.Subscribe selector={(state) => [state.values.mode, state.errors] as const}>
        {([mode, errors]) => {
          if (mode !== 'selected') {
            return null
          }

          return (
            <form.Field name="changes">
              {(field) => {
                return (
                  <ConnectionGrantToolSelections
                    id={id}
                    tools={tools}
                    selections={grant?.selections ?? []}
                    changes={field.state.value}
                    pending={pending}
                    errors={errors}
                    onChange={field.handleChange}
                  />
                )
              }}
            </form.Field>
          )
        }}
      </form.Subscribe>
      {error && (
        <p id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
    </form>
  )
}
