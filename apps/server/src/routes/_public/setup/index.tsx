import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { OperatorProofPage } from '../../../components/identity/collaborative-setup'
import { queryOptions } from '../../../queries'

export const Route = createFileRoute('/_public/setup/')({
  validateSearch: (input: Record<string, unknown>): { github?: 'failed' } => {
    return input.github === 'failed' ? { github: 'failed' } : {}
  },
  component: Setup,
})
function Setup() {
  const { data: status } = useSuspenseQuery(queryOptions.installation.status())
  const { github } = Route.useSearch()

  if (!status.githubConfigured) {
    return (
      <main>
        <h1 className="text-3xl font-semibold tracking-tight">Claim the installation</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Configure <code>GITHUB_CLIENT_ID</code> and <code>GITHUB_CLIENT_SECRET</code> on the
          server before continuing with setup.
        </p>
      </main>
    )
  }

  return (
    <OperatorProofPage
      complete={status.setup === 'complete'}
      failed={github === 'failed'}
      purpose="setup"
    />
  )
}
