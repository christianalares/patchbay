import {
  type clientConsentConnectionsSchema,
  clientConsentSubmissionSchema,
  personalWorkspaceName,
} from '@patchbay/contracts'
import { useForm } from '@tanstack/react-form'
import { useState } from 'react'
import { Icon } from '../icon'
import { ProviderLogo } from '../provider-logo'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { FieldError } from '../ui/field'
import { ToolSelectionCheckbox, ToolSelectionList } from './tool-selection-list'

type ConsentSubmission = typeof clientConsentSubmissionSchema._input
type Connection = (typeof clientConsentConnectionsSchema._output)[number]

export function ClientConsentForm({
  connections,
  defaults,
  error,
  selectionError,
  formId,
  pending,
  onSubmit,
}: {
  connections: Connection[]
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
      className="flex min-h-0 flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()

        if (!pending) {
          void form.handleSubmit()
        }
      }}
    >
      {connections.length ? (
        <form.Field name="toolChoices">
          {(field) => {
            const choices = field.state.value
            const errors = field.state.meta.errors
            const invalid = !!selectionError || errors.length > 0
            let selectedTools = 0
            let selectedConnections = 0
            const connectionCounts = connections.map((connection) => {
              const selected = connection.tools.filter(({ id }) => {
                return Object.hasOwn(choices, id)
              }).length
              selectedTools += selected
              selectedConnections += Number(selected > 0)

              return { connection, selected }
            })

            function setTools(tools: Connection['tools'], selected: boolean) {
              field.handleChange((current) => {
                const next = { ...current }

                for (const { id, revision } of tools) {
                  if (selected) {
                    next[id] = revision
                  } else {
                    delete next[id]
                  }
                }

                return next
              })
            }

            return (
              // biome-ignore lint/a11y/useSemanticElements: native fieldset contents overlap the footer when the layout shrinks.
              <div
                role="group"
                aria-label="Tool selection"
                aria-invalid={invalid || undefined}
                aria-describedby={invalid ? selectionErrorId : undefined}
                className="flex min-h-0 min-w-0 flex-col gap-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-foreground">Tool access</h2>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pending}
                    onClick={() => {
                      setTools(
                        connections.flatMap(({ tools }) => tools),
                        true,
                      )
                    }}
                  >
                    Select all current tools
                  </Button>
                </div>
                <section
                  aria-label="Connections"
                  // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users can scroll the Connection list.
                  tabIndex={0}
                  className="max-h-[min(36dvh,24rem)] min-h-0 divide-y overflow-y-auto overscroll-contain rounded-lg border p-1"
                >
                  {connectionCounts.map(({ connection, selected }) => {
                    return (
                      <ConsentConnection
                        key={connection.id}
                        connection={connection}
                        choices={choices}
                        selected={selected}
                        pending={pending}
                        onChange={setTools}
                      />
                    )
                  })}
                </section>
                <p role="status" className="text-sm font-medium text-foreground">
                  {selectedTools} {selectedTools === 1 ? 'tool' : 'tools'} selected
                  {selectedConnections > 0 &&
                    ` across ${selectedConnections} ${selectedConnections === 1 ? 'Connection' : 'Connections'}`}
                </p>
                <FieldError id={selectionErrorId} errors={errors}>
                  {selectionError}
                </FieldError>
              </div>
            )
          }}
        </form.Field>
      ) : (
        <>
          <h2 className="text-base font-semibold text-foreground">Tool access</h2>
          <p>No Workspace tools are available to select.</p>
        </>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}

function ConsentConnection({
  connection,
  choices,
  selected,
  pending,
  onChange,
}: {
  connection: Connection
  choices: ConsentSubmission['toolChoices']
  selected: number
  pending: boolean
  onChange: (tools: Connection['tools'], selected: boolean) => void
}) {
  const [hasOpened, setHasOpened] = useState(false)
  const { id, name, tools, workspaceName } = connection
  const workspace = workspaceName === null ? personalWorkspaceName : `${workspaceName} (Shared)`
  const descriptionId = `consent-workspace-${id}`
  const allSelected = tools.length > 0 && selected === tools.length

  return (
    <fieldset aria-label={name} aria-describedby={descriptionId} className="min-w-0">
      <Collapsible
        onOpenChange={(open) => {
          if (open) {
            setHasOpened(true)
          }
        }}
      >
        <div className="flex items-center gap-1 pl-3">
          <Checkbox
            aria-label={`Select all current tools for ${name} in ${workspace}`}
            checked={allSelected}
            indeterminate={selected > 0 && !allSelected}
            disabled={pending || !tools.length}
            onCheckedChange={(checked) => onChange(tools, checked)}
          />
          <CollapsibleTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                className="h-auto min-w-0 flex-1 justify-between gap-2 py-2 text-left whitespace-normal"
              />
            }
          >
            <span className="flex min-w-0 items-center gap-2">
              <ProviderLogo
                providerId={connection.bundledProviderId ?? undefined}
                name={name}
                className="size-8 rounded-md [&>img]:size-5 [&>svg]:size-4"
              />
              <span className="min-w-0 wrap-anywhere">
                <span className="block text-foreground">{name}</span>
                <span
                  id={descriptionId}
                  className="block text-xs font-normal text-muted-foreground"
                >
                  {workspace}
                </span>
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-1.5 text-xs font-normal text-muted-foreground">
              {selected} of {tools.length} tools
              <Icon name="chevronRight" className="group-aria-expanded/button:rotate-90" />
            </span>
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent keepMounted className="px-3 pt-1 pb-2 pl-9">
          {hasOpened && (
            <ToolSelectionList
              tools={tools}
              searchLabel={`Find tools in ${name}`}
              renderTool={(tool) => {
                return (
                  <ToolSelectionCheckbox
                    id={`consent-${id}-${tool.id}`}
                    name={tool.name}
                    checked={Object.hasOwn(choices, tool.id)}
                    disabled={pending}
                    onChange={(checked) => onChange([tool], checked)}
                  />
                )
              }}
            />
          )}
        </CollapsibleContent>
      </Collapsible>
    </fieldset>
  )
}
