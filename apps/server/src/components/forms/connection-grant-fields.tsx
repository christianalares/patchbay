import type { MutationInput } from '../../mutations'
import type { QueryOutput } from '../../queries'
import { effectLabels } from '../tool-policies/tool-policy-view'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { Field, FieldError, FieldLabel } from '../ui/field'
import { AccessModeChoices } from './access-mode-choices'
import { ToolSelectionList } from './tool-selection-list'

type Matrix = QueryOutput['memberConnectionGrants']['matrix']
type SaveInput = MutationInput['memberConnectionGrants']['save']
type Selection = NonNullable<Matrix['members'][number]['grant']>['selections']

const modeHelp = {
  all: 'Allows every available tool, including new tools.',
  selected: 'Allows your current selections. Changed tools need review and selection again.',
  'read-only':
    'Allows only tools with a current Read-only classification. Review effects in Tools.',
}

const readOnlyWithoutReview =
  'Only tools with a current Read-only classification are allowed. Unclassified tools stay blocked. Effect review is unavailable here. Choose Selected tools for specific tools or All tools for every available tool, including new ones.'

export function ConnectionGrantMode({
  id,
  value,
  pending,
  invalid = false,
  toolClassification = true,
  onChange,
  onBlur = () => {},
}: {
  id: string
  value: SaveInput['mode']
  pending: boolean
  invalid?: boolean
  toolClassification?: boolean
  onChange: (mode: SaveInput['mode']) => void
  onBlur?: () => void
}) {
  const help =
    value === 'read-only' && !toolClassification ? readOnlyWithoutReview : modeHelp[value]

  return (
    <Field>
      <AccessModeChoices
        id={id}
        value={value}
        pending={pending}
        invalid={invalid}
        descriptionId={`${id}-help`}
        onChange={onChange}
        onBlur={onBlur}
      />
      <p id={`${id}-help`} className="text-sm text-muted-foreground">
        {help}
      </p>
    </Field>
  )
}

export function ConnectionGrantToolSelections({
  id,
  tools,
  selections = [],
  changes,
  pending,
  errors = [],
  onChange,
}: {
  id: string
  tools: Matrix['tools']
  selections?: Selection
  changes: SaveInput['changes']
  pending: boolean
  errors?: string[]
  onChange: (changes: SaveInput['changes']) => void
}) {
  const errorId = errors.length > 0 ? `${id}-selection-error` : undefined

  if (tools.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Refresh tools from the Connection’s Overview to see tools available for selection.
      </p>
    )
  }

  const savedById = new Map(selections.map((selection) => [selection.toolId, selection]))
  const changesById = new Map(changes.map((change) => [change.toolId, change]))
  const selectedCount = tools.filter(({ id }) => {
    return changesById.get(id)?.selected ?? savedById.get(id)?.current
  }).length

  return (
    <fieldset
      className="min-w-0 space-y-3 rounded-md border p-3"
      disabled={pending}
      aria-describedby={errorId}
      aria-invalid={errors.length > 0}
    >
      <legend className="px-2 text-sm font-medium">Tool selections</legend>
      <p role="status" className="text-sm text-muted-foreground">
        {selectedCount} of {tools.length} tools selected
      </p>
      <ToolSelectionList
        tools={tools}
        scrollable
        renderTool={(tool) => {
          const original = savedById.get(tool.id)
          const change = changesById.get(tool.id)
          const selectionId = `${id}-${tool.id}`
          const descriptionId = `${selectionId}-description`
          const selectable = tool.available && tool.fingerprint !== null
          const staleSelection = !!original && !original.current
          const staleDraft =
            change?.selected &&
            (!selectable ||
              change.definitionFingerprint !== tool.fingerprint ||
              change.observationRevision !== tool.observationRevision)

          const updateChange = (selected?: boolean) => {
            const next = changes.filter(({ toolId }) => toolId !== tool.id)

            if (selected !== undefined) {
              next.push({
                toolId: tool.id,
                definitionFingerprint: tool.fingerprint,
                observationRevision: tool.observationRevision,
                selected,
              })
            }

            onChange(next)
          }

          return (
            <Field orientation="horizontal" className="flex-wrap gap-2 py-1">
              <Checkbox
                id={selectionId}
                checked={change?.selected ?? original?.current ?? false}
                disabled={pending || (!selectable && !change?.selected)}
                aria-describedby={errorId ? `${descriptionId} ${errorId}` : descriptionId}
                onCheckedChange={(selected) => {
                  updateChange(selected === (original?.current ?? false) ? undefined : selected)
                }}
              />
              <FieldLabel htmlFor={selectionId} className="wrap-anywhere">
                {tool.name}
              </FieldLabel>
              <span id={descriptionId} className="text-xs text-muted-foreground">
                {selectable ? effectLabels[tool.classification.value] : 'Unavailable'}
                {staleSelection && ' · Previous selection invalidated'}
                {staleSelection && change?.selected === false && ' · Removal pending'}
                {staleDraft && ' · Selection changed. Clear it before selecting again.'}
              </span>
              {staleSelection && !change?.selected && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pending}
                  aria-label={`${change ? 'Undo removal of' : 'Remove'} saved selection for ${tool.name}`}
                  aria-describedby={descriptionId}
                  onClick={() => updateChange(change ? undefined : false)}
                >
                  {change ? 'Undo removal' : 'Remove saved selection'}
                </Button>
              )}
            </Field>
          )
        }}
      />
      <FieldError id={errorId} errors={errors.map((message) => ({ message }))} />
    </fieldset>
  )
}
