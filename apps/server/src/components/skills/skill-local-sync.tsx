import { localSkillName, skillNameSchema } from '@patchbay/contracts'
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
  if (!prefix) {
    return null
  }

  const localName = localSkillName(name, prefix)
  return (
    <dl className="mt-3 text-sm">
      <dt className="font-medium">Local sync name</dt>
      <dd className="wrap-anywhere">{localName}</dd>
      <dd className="text-muted-foreground">
        {skillNameSchema.safeParse(localName).success
          ? 'Name for the next sync.'
          : 'Too long for the next sync. Shorten the prefix or rename the skill.'}
      </dd>
    </dl>
  )
}
