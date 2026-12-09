import { localSkillName, skillLocalSyncPrefixSchema, skillNameSchema } from '@patchbay/contracts'
import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { mutationOptions } from '../../mutations'
import { QueryError } from '../dashboard/query-state'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Field, FieldDescription, FieldLabel } from '../ui/field'
import { Input } from '../ui/input'

export function SkillLocalSyncSettings({
  personalId,
  prefix,
}: {
  personalId: string
  prefix: string | null
}) {
  const fieldId = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const save = useMutation(mutationOptions.skills.setLocalSyncPrefix())
  const value = draft ?? prefix ?? ''
  const changed = value !== (prefix ?? '')
  const valid = skillLocalSyncPrefixSchema.safeParse(value || null).success

  return (
    <form
      className="space-y-2 border-b px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (changed && valid && !save.isPending) {
          save.mutate({ personalId, prefix: value || null }, { onSuccess: () => setDraft(null) })
        }
      }}
    >
      <Field>
        <FieldLabel htmlFor={fieldId}>Local sync prefix</FieldLabel>
        <Input
          id={fieldId}
          aria-describedby={`${fieldId}-hint`}
          aria-invalid={!valid}
          value={value}
          onChange={(event) => setDraft(event.target.value)}
          disabled={save.isPending}
          autoComplete="off"
          spellCheck={false}
        />
        <FieldDescription id={`${fieldId}-hint`}>
          {valid
            ? 'Leave blank to use authored names.'
            : 'Use up to 24 lowercase letters, digits and single internal hyphens.'}
        </FieldDescription>
      </Field>
      <Button type="submit" variant="outline" disabled={!changed || !valid || save.isPending}>
        {save.isPending ? 'Saving…' : 'Save prefix'}
      </Button>
      {save.error && (
        <QueryError title="Local sync prefix could not be saved" message={save.error.message} />
      )}
    </form>
  )
}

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
