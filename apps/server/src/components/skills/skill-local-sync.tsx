import { localSkillName } from '@patchbay/contracts'
import { Badge } from '../ui/badge'

export function SkillLocalSyncBadge({ prefix }: { prefix: string | null }) {
  return (
    prefix && (
      <Badge variant="outline" className="max-w-24" title={`Local sync prefix ${prefix}`}>
        <span className="truncate">{prefix}</span>
      </Badge>
    )
  )
}

export function SkillLocalSyncName({ name, prefix }: { name: string; prefix: string | null }) {
  const localName = localSkillName(name, prefix)
  if (!prefix && localName) {
    return null
  }

  return (
    <dl className="mt-3 text-sm">
      <dt className="font-medium">Local sync name</dt>
      {localName && <dd className="wrap-anywhere">{localName}</dd>}
      <dd className="text-muted-foreground">
        {localName
          ? 'Name for the next sync.'
          : 'No portable name for the next sync. Change the prefix or rename the skill.'}
      </dd>
    </dl>
  )
}
