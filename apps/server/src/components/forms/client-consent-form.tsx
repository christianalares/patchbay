import type { clientConsentToolChoicesSchema, consumerInteractionSchema } from '@patchbay/contracts'
import { useForm } from '@tanstack/react-form'
import { Checkbox } from '../ui/checkbox'
import { Field, FieldLabel } from '../ui/field'

type Consent = Extract<typeof consumerInteractionSchema._output, { stage: 'personal-consent' }>
type ToolChoices = typeof clientConsentToolChoicesSchema._input

export function ClientConsentForm({
  connections,
  formId,
  pending,
  onSubmit,
}: {
  connections: Consent['connections']
  formId: string
  pending: boolean
  onSubmit: (choices: ToolChoices) => void
}) {
  const toolChoices: ToolChoices = {}
  const form = useForm({
    defaultValues: { toolChoices },
    onSubmit: ({ value }) => onSubmit(value.toolChoices),
  })

  return (
    <form
      id={formId}
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (!pending) {
          void form.handleSubmit()
        }
      }}
    >
      <h2 className="text-base font-semibold text-foreground">Personal Workspace tools</h2>
      {connections.length ? (
        <>
          <p>Choose the tools this client can use through your connected accounts.</p>
          <form.Field name="toolChoices">
            {(field) => {
              return (
                <div className="space-y-2">
                  {connections.map((connection) => {
                    return (
                      <fieldset key={connection.id} className="rounded-lg border px-3 pb-2">
                        <legend className="wrap-anywhere px-1 text-sm font-medium text-foreground">
                          {connection.name}
                        </legend>
                        {connection.tools.map((tool) => {
                          return (
                            <Field key={tool.id} orientation="horizontal" className="gap-2 py-1">
                              <Checkbox
                                id={tool.id}
                                checked={Object.hasOwn(field.state.value, tool.id)}
                                disabled={pending}
                                onCheckedChange={(checked) => {
                                  const choices = { ...field.state.value }
                                  if (checked) {
                                    choices[tool.id] = tool.revision
                                  } else {
                                    delete choices[tool.id]
                                  }
                                  field.handleChange(choices)
                                }}
                              />
                              <FieldLabel htmlFor={tool.id} className="wrap-anywhere font-mono">
                                {tool.name}
                              </FieldLabel>
                            </Field>
                          )
                        })}
                      </fieldset>
                    )
                  })}
                </div>
              )
            }}
          </form.Field>
        </>
      ) : (
        <p>No Personal Workspace tools are available to select.</p>
      )}
    </form>
  )
}
