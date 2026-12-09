import type { SkillAccess } from '@patchbay/contracts'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { mutationOptions } from '../../mutations'
import { QueryError } from '../dashboard/query-state'
import { Button } from '../ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'

const accessOptions = [
  { value: 'none', label: 'No access' },
  { value: 'read', label: 'Read' },
  { value: 'write', label: 'Write' },
] as const

export function ClientSkillAccess({
  authorizationId,
  personalId,
  access,
  allowed,
}: {
  authorizationId: string
  personalId: string
  access: SkillAccess
  allowed: boolean
}) {
  const save = useMutation(mutationOptions.consumer.setClientSkillAccess())
  const [draft, setDraft] = useState<SkillAccess | null>(null)

  return (
    <section
      aria-label="Personal Workspace Skills access"
      className="space-y-2 rounded-lg border bg-card px-3 py-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium">Skills access</h2>
          <p className="text-sm text-muted-foreground">
            {allowed ? 'Personal Workspace' : 'Paused by the Workspace limit'}
          </p>
        </div>
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (draft && draft !== access && !save.isPending) {
              save.mutate(
                { authorizationId, personalId, access: draft },
                { onSuccess: () => setDraft(null) },
              )
            }
          }}
        >
          <Select<SkillAccess>
            items={accessOptions}
            value={draft ?? access}
            disabled={save.isPending}
            onValueChange={setDraft}
          >
            <SelectTrigger aria-label="Skills access">
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              {accessOptions.map(({ value, label }) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="submit"
            variant="outline"
            disabled={!draft || draft === access || save.isPending}
          >
            {save.isPending ? 'Saving…' : 'Save access'}
          </Button>
        </form>
      </div>
      {save.error && (
        <QueryError title="Skills access could not be saved" message={save.error.message} />
      )}
    </section>
  )
}
