import {
  type clientConsentConnectionsSchema,
  clientConsentSubmissionSchema,
  personalWorkspaceName,
} from '@patchbay/contracts'
import { useForm } from '@tanstack/react-form'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { Field, FieldError, FieldLabel } from '../ui/field'

type ConsentSubmission = typeof clientConsentSubmissionSchema._input

export function ClientConsentForm({
  connections,
  defaults,
  error,
  selectionError,
  formId,
  pending,
  onSubmit,
}: {
  connections: typeof clientConsentConnectionsSchema._output
  defaults: ConsentSubmission
  error: string | undefined
  selectionError: string | undefined
  formId: string
  pending: boolean
  onSubmit: (submission: ConsentSubmission) => void
}) {
  const form = useForm({
    defaultValues: defaults,
    validators: { onSubmit: clientConsentSubmissionSchema },
    onSubmit: ({ value }) => onSubmit(value),
  })
  const selectionErrorId = `${formId}-selection-error`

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
      <h2 className="text-base font-semibold text-foreground">Tool access</h2>
      {connections.length ? (
        <>
          <p>Choose the tools this client can use through your connected accounts.</p>
          <form.Field name="toolChoices">
            {(field) => {
              const errors = field.state.meta.errors
              const invalid = !!selectionError || errors.length > 0

              return (
                <fieldset
                  aria-label="Tool selection"
                  aria-invalid={invalid || undefined}
                  aria-describedby={invalid ? selectionErrorId : undefined}
                  className="space-y-2"
                >
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending}
                    onClick={() => {
                      const choices: ConsentSubmission['toolChoices'] = {}
                      for (const { tools } of connections) {
                        for (const { id, revision } of tools) {
                          choices[id] = revision
                        }
                      }

                      field.handleChange(choices)
                    }}
                  >
                    Select all current tools
                  </Button>
                  {connections.map((connection) => {
                    const workspaceDescription = `${formId}-workspace-${connection.id}`

                    return (
                      <fieldset
                        key={connection.id}
                        aria-describedby={workspaceDescription}
                        className="rounded-lg border px-3 pb-2"
                      >
                        <legend className="wrap-anywhere px-1 text-sm font-medium text-foreground">
                          {connection.name}
                        </legend>
                        <p id={workspaceDescription} className="wrap-anywhere text-xs">
                          {connection.workspaceName === null
                            ? personalWorkspaceName
                            : `${connection.workspaceName} (Shared)`}
                        </p>
                        {connection.tools.map((tool) => {
                          return (
                            <Field key={tool.id} orientation="horizontal" className="gap-2 py-1">
                              <Checkbox
                                id={tool.id}
                                checked={Object.hasOwn(field.state.value, tool.id)}
                                disabled={pending}
                                onCheckedChange={(checked) => {
                                  field.handleChange((current) => {
                                    const choices = { ...current }

                                    if (checked) {
                                      choices[tool.id] = tool.revision
                                    } else {
                                      delete choices[tool.id]
                                    }

                                    return choices
                                  })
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
                  <FieldError id={selectionErrorId} errors={errors}>
                    {selectionError}
                  </FieldError>
                </fieldset>
              )
            }}
          </form.Field>
        </>
      ) : (
        <p>No Workspace tools are available to select.</p>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}
