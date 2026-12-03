import { builtInPatchbayConnection } from '@patchbay/contracts'
import { tryCatch } from '@patchbay/utils'
import { createFileRoute, getRouteApi, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { Icon } from '../../../../components/icon'
import { PageContent, PageDescription } from '../../../../components/page'
import { Button } from '../../../../components/ui/button'

const layout = getRouteApi('/_protected/connections/patchbay')

export const Route = createFileRoute('/_protected/connections/patchbay/')({
  component: Overview,
})

function Overview() {
  const tools = layout.useLoaderData()
  const { personalWorkspace } = Route.useRouteContext()
  const hasSkillSync = tools.some(
    ({ name }) => name === builtInPatchbayConnection.shortcutList.name,
  )

  return (
    <PageContent aria-label="Overview">
      <PageDescription>
        Patchbay provides read-only tools that run inside this installation. Each client's current
        authorization determines the Connections it can see.
      </PageDescription>
      <PromptCard
        title="List accessible Connections"
        description="Ask your connected MCP client for the exact Connection names and the Workspace each belongs to. Patchbay reads this inventory from saved data."
        prompt="What Connections do you have access to? Include the Workspace for each one."
        copyLabel="Copy inventory prompt"
      />
      {hasSkillSync && (
        <PromptCard
          title="Sync Connection Shortcuts"
          description="Patchbay publishes Connection Shortcuts. A connected client with filesystem access can install them in its local skills directory."
          prompt="Sync my Patchbay skills"
          copyLabel="Copy sync prompt"
        />
      )}
      <section className="space-y-2 rounded-xl border bg-card p-5 text-sm">
        <h2 className="font-semibold">Client access</h2>
        {personalWorkspace ? (
          <p className="text-muted-foreground">
            Client Workspace selections and current Connection Grants control the inventory.
          </p>
        ) : (
          <p className="text-muted-foreground">
            Each Client Authorization's Access Group controls which Connections and Connection
            Shortcuts it can see.
          </p>
        )}
        <Link
          to={personalWorkspace ? '/clients' : '/access-groups'}
          className="inline-block font-medium underline-offset-4 hover:underline"
        >
          {personalWorkspace ? 'Manage clients' : 'View Access Groups'}
        </Link>
      </section>
    </PageContent>
  )
}

function PromptCard({
  title,
  description,
  prompt,
  copyLabel,
}: {
  title: string
  description: string
  prompt: string
  copyLabel: string
}) {
  const [copyStatus, setCopyStatus] = useState('')

  async function copyPrompt() {
    const [error] = await tryCatch(() => navigator.clipboard.writeText(prompt))

    setCopyStatus(error ? 'Clipboard unavailable. Select and copy the prompt.' : 'Prompt copied.')
  }

  return (
    <section className="space-y-3 rounded-xl border bg-card p-5 text-sm">
      <h2 className="font-semibold">{title}</h2>
      <p className="text-muted-foreground">{description}</p>
      <div className="flex flex-wrap items-center gap-3">
        <code className="min-w-0 rounded-md bg-muted px-3 py-2 text-xs">{prompt}</code>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={copyLabel}
          onClick={copyPrompt}
        >
          <Icon name="copy" className="size-4" />
          Copy prompt
        </Button>
      </div>
      <p role="status" className="text-muted-foreground empty:sr-only">
        {copyStatus}
      </p>
    </section>
  )
}
