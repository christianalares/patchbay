import { tryCatch } from '@patchbay/utils'
import { useState } from 'react'
import { modals } from '../../overlays'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '../ui/input-group'

export function CopyInvitationLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false)

  return (
    <>
      <Button
        variant="outline"
        size="icon-sm"
        aria-label={copied ? 'Copied' : 'Copy link'}
        title={copied ? 'Copied' : 'Copy link'}
        onClick={async (event) => {
          const button = event.currentTarget
          const [error] = await tryCatch(() => navigator.clipboard.writeText(url))
          if (!button.isConnected) {
            return
          }

          setCopied(!error)
          if (error) {
            modals.pushModal('shareInvitation', { url })
          }
        }}
      >
        <Icon name={copied ? 'check' : 'copy'} />
      </Button>
      <span role="status" className="sr-only">
        {copied && 'Invitation link copied.'}
      </span>
    </>
  )
}

export function InvitationLink({ url }: { url: string }) {
  const [copyStatus, setCopyStatus] = useState<'copied' | 'failed'>()

  return (
    <div className="min-w-0 flex-1 space-y-1.5">
      <InputGroup className="bg-background/60 dark:bg-background/60">
        <InputGroupInput
          aria-label="Invitation link"
          value={url}
          readOnly
          className="truncate text-muted-foreground focus:text-foreground"
          onFocus={(event) => event.currentTarget.select()}
        />
        <InputGroupAddon align="inline-end" className="border-l px-0.5 py-0 has-[>button]:mr-0">
          <InputGroupButton
            size="xs"
            className="w-25 text-foreground"
            onClick={async () => {
              const [error] = await tryCatch(() => navigator.clipboard.writeText(url))
              setCopyStatus(error ? 'failed' : 'copied')
            }}
          >
            {copyStatus === 'copied' ? <Icon name="check" /> : <Icon name="copy" />}
            {copyStatus === 'copied' ? 'Copied' : 'Copy link'}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      <p
        role="status"
        className={copyStatus === 'failed' ? 'text-xs text-muted-foreground' : 'sr-only'}
      >
        {copyStatus === 'failed' && 'Select the URL to copy it.'}
        {copyStatus === 'copied' && 'Invitation link copied.'}
      </p>
    </div>
  )
}
