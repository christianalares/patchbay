import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { OperatorProofPage } from '../../../components/identity/collaborative-setup'
import { queryOptions } from '../../../queries'

export const Route = createFileRoute('/_public/recovery/')({
  validateSearch: (input: Record<string, unknown>): { github?: 'failed' } => {
    return input.github === 'failed' ? { github: 'failed' } : {}
  },
  component: Recovery,
})

function Recovery() {
  const { data: status } = useSuspenseQuery(queryOptions.installation.status())
  const { github } = Route.useSearch()

  return (
    <OperatorProofPage
      complete={status.setup === 'complete'}
      failed={github === 'failed'}
      purpose="recovery"
    />
  )
}
