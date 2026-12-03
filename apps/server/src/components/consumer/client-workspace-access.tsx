import { useId } from 'react'
import type { QueryOutput } from '../../queries'
import { Checkbox } from '../ui/checkbox'
import { Label } from '../ui/label'

type WorkspaceAccess = NonNullable<
  QueryOutput['consumer']['personalAuthorizations']['items'][number]['workspaceAccess']
>

export function ClientWorkspaceAccess({
  access,
  disabled,
  onAutomaticChange,
  onWorkspaceChange,
}: {
  access: WorkspaceAccess
  disabled: boolean
  onAutomaticChange: (enabled: boolean) => void
  onWorkspaceChange: (workspaceId: string, enabled: boolean) => void
}) {
  const id = useId()
  const headingId = `${id}-heading`
  const automaticId = `${id}-automatic`
  const automaticDescriptionId = `${id}-automatic-description`

  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-3 border-t pt-4">
      <div className="space-y-1">
        <h3 id={headingId} className="text-sm font-medium">
          Workspace access
        </h3>
        <p className="text-xs text-muted-foreground">
          Changes apply immediately. Shared tools follow your current Connection Grants.
        </p>
      </div>
      <div className="space-y-2 border-b pb-3">
        <div className="flex items-center gap-2">
          <Checkbox
            id={automaticId}
            aria-describedby={automaticDescriptionId}
            checked={access.autoIncludeSharedWorkspaces}
            disabled={disabled}
            onCheckedChange={onAutomaticChange}
          />
          <Label htmlFor={automaticId}>Include newly joined Shared Workspaces</Label>
        </div>
        <p id={automaticDescriptionId} className="text-xs text-muted-foreground">
          Changing this setting keeps your current selections.
        </p>
      </div>
      <ul className="space-y-3">
        {access.workspaces.map(({ id: workspaceId, name, kind, enabled }) => {
          const controlId = `${id}-${workspaceId}`
          const kindLabel = kind === 'personal' ? 'Personal' : 'Shared'

          return (
            <li key={workspaceId} className="flex items-center gap-2">
              <Checkbox
                id={controlId}
                aria-label={`${name} (${kindLabel})`}
                checked={enabled}
                disabled={disabled}
                onCheckedChange={(checked) => {
                  onWorkspaceChange(workspaceId, checked)
                }}
              />
              <Label htmlFor={controlId} className="min-w-0">
                <span className="min-w-0 break-words">{name}</span>
                <span className="shrink-0 text-muted-foreground">{kindLabel}</span>
              </Label>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
