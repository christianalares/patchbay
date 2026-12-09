import { skillLocalSyncPrefixSchema } from '@patchbay/contracts'
import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { mutationOptions } from '../../mutations'
import { QueryError } from '../dashboard/query-state'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { Field, FieldDescription, FieldLabel } from '../ui/field'
import { Input } from '../ui/input'
import { Popover, PopoverContent, PopoverDescription, PopoverTrigger } from '../ui/popover'

export function SkillLocalSyncPrefixForm({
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
        <div className="flex items-center justify-between gap-2">
          <FieldLabel htmlFor={fieldId}>Prefix</FieldLabel>
          <Popover>
            <PopoverTrigger
              render={<Button type="button" variant="ghost" size="icon-xs" />}
              aria-label="About the skill prefix"
              openOnHover
              className="cursor-help text-muted-foreground"
            >
              <Icon name="info" />
            </PopoverTrigger>
            <PopoverContent
              side="right"
              align="start"
              initialFocus={false}
              aria-label="Skill prefix"
            >
              <PopoverDescription>
                The prefix goes before every skill name when you sync. For example, with{' '}
                <code>pb</code>, <code>memories</code> becomes <code>pb-memories</code>. Leave it
                blank to use the original names.
              </PopoverDescription>
            </PopoverContent>
          </Popover>
        </div>
        <Input
          id={fieldId}
          aria-describedby={valid ? undefined : `${fieldId}-hint`}
          aria-invalid={!valid}
          value={value}
          onChange={(event) => setDraft(event.target.value)}
          disabled={save.isPending}
          autoComplete="off"
          spellCheck={false}
        />
        {!valid && (
          <FieldDescription id={`${fieldId}-hint`}>
            Use up to 24 lowercase letters, digits and single internal hyphens.
          </FieldDescription>
        )}
      </Field>
      <Button type="submit" variant="outline" disabled={!changed || !valid || save.isPending}>
        {save.isPending ? 'Saving…' : 'Save prefix'}
      </Button>
      {save.error && <QueryError title="Prefix could not be saved" message={save.error.message} />}
    </form>
  )
}
