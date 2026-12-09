import type { SkillStatus } from '@patchbay/contracts'
import { Link } from '@tanstack/react-router'
import { useId } from 'react'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { Switch } from '../ui/switch'
import { tabsListVariants, tabsTriggerClassName } from '../ui/tabs'

export function SkillStatusFilter({ status }: { status: SkillStatus }) {
  return (
    <nav aria-label="Skill status" className={tabsListVariants()}>
      <Link
        to="/skills"
        activeOptions={{ exact: true }}
        aria-current={status === 'enabled' ? 'true' : undefined}
        className={tabsTriggerClassName}
        data-active={status === 'enabled' ? '' : undefined}
      >
        Enabled
      </Link>
      <Link
        to="/skills"
        search={{ status: 'disabled' }}
        activeOptions={{ exact: true }}
        aria-current={status === 'disabled' ? 'true' : undefined}
        className={tabsTriggerClassName}
        data-active={status === 'disabled' ? '' : undefined}
      >
        Disabled
      </Link>
    </nav>
  )
}

type StatusControlProps = {
  enabled: boolean
  pending: boolean
  onChange: (enabled: boolean) => void
}

function SkillEnabledSwitch({ enabled, pending, onChange }: StatusControlProps) {
  const labelId = useId()
  return (
    <div className="flex min-h-9 items-center gap-3 text-sm font-medium">
      <span id={labelId}>Enabled</span>
      <Switch
        aria-labelledby={labelId}
        checked={enabled}
        disabled={pending}
        onCheckedChange={onChange}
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
        aria-label={`Actions for ${name}`}
        disabled={pending}
      >
        <Icon name="ellipsis" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => onChange(!enabled)}>
          {enabled ? 'Disable' : 'Enable'}
        </DropdownMenuItem>
        {!enabled && <DeleteSkillMenuItem onDelete={onDelete} />}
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
      {!enabled && (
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
      )}
    </>
  )
}

function DeleteSkillMenuItem({ onDelete }: { onDelete: () => void }) {
  return (
    <DropdownMenuItem variant="destructive" onClick={onDelete}>
      <Icon name="trash" />
      Delete…
    </DropdownMenuItem>
  )
}
