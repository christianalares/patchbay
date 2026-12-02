import { tryCatch } from '@patchbay/utils'
import { useState } from 'react'
import { Button } from '../ui/button'
import { Input } from '../ui/input'

export function InvitationLink({
  url,
  label = 'Invitation link',
}: {
  url: string
  label?: string
}) {
  const [copyStatus, setCopyStatus] = useState('')

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Input
          aria-label={label}
          value={url}
          readOnly
          className="min-w-40 font-mono text-xs"
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button
          variant="outline"
          size="sm"
          onClick={async () => {
            const [error] = await tryCatch(() => navigator.clipboard.writeText(url))
            setCopyStatus(error ? 'Select the URL to copy it.' : 'Invitation link copied.')
          }}
        >
          Copy link
        </Button>
      </div>
      {copyStatus && (
        <p role="status" className="text-xs text-muted-foreground">
          {copyStatus}
        </p>
      )}
    </div>
  )
}
