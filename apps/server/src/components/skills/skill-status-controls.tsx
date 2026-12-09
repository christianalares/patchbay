import { useId } from 'react'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { Label } from '../ui/label'
import { Switch } from '../ui/switch'

type StatusControlProps = {
  enabled: boolean
  pending: boolean
  onChange: (enabled: boolean) => void
}

function SkillEnabledSwitch({ enabled, pending, onChange }: StatusControlProps) {
  const switchId = useId()

  return (
    <div className="flex min-h-9 items-center gap-3 text-sm font-medium">
      <Label htmlFor={switchId} className={pending ? 'cursor-wait' : 'cursor-pointer'}>
        {enabled ? 'Enabled' : 'Disabled'}
      </Label>
      <Switch
        id={switchId}
        aria-label="Enabled or Disabled"
        nativeButton
        render={<button type="button" />}
        checked={enabled}
        disabled={pending}
        onCheckedChange={onChange}
        className="cursor-pointer data-checked:[&>[data-slot=switch-thumb]]:origin-right data-unchecked:[&>[data-slot=switch-thumb]]:origin-left motion-safe:hover:not-data-disabled:[&>[data-slot=switch-thumb]]:scale-x-110 motion-reduce:[&>[data-slot=switch-thumb]]:transition-none"
      />
    </div>
  )
}

export function SkillRowActions({
  name,
  enabled,
  pending,
  onChange,
  onDelete,
}: StatusControlProps & { name: string; onDelete: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" />}
        aria-label={`Actions for ${name}${enabled ? '' : ' (disabled)'}`}
        disabled={pending}
      >
        <Icon name="ellipsis" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => onChange(!enabled)}>
          {enabled ? 'Disable' : 'Enable'}
        </DropdownMenuItem>
        <DeleteSkillMenuItem onDelete={onDelete} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function SkillDetailActions({
  enabled,
  pending,
  onChange,
  onDelete,
}: StatusControlProps & { onDelete: () => void }) {
  return (
    <>
      <SkillEnabledSwitch enabled={enabled} pending={pending} onChange={onChange} />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="outline" size="icon" />}
          aria-label="Skill actions"
          disabled={pending}
        >
          <Icon name="ellipsis" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DeleteSkillMenuItem onDelete={onDelete} />
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

function DeleteSkillMenuItem({ onDelete }: { onDelete: () => void }) {
  return (
    <DropdownMenuItem variant="destructive" onClick={onDelete}>
      <Icon name="trash" />
      Delete
    </DropdownMenuItem>
  )
}
