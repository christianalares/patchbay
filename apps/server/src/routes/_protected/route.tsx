import { tryCatch } from '@patchbay/utils'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { WorkspaceLayout } from '../../components/workspaces/workspace-layout'
import { clearProtectedQueries } from '../../lib/protected-cache'
import { queryOptions } from '../../queries'

export const Route = createFileRoute('/_protected')({
  beforeLoad: async ({ context }) => {
    const identityQuery = queryOptions.identity.workspace()
    const previousWorkspace = context.queryClient.getQueryData(identityQuery.queryKey)
    const [error, workspace] = await tryCatch(() => {
      return context.queryClient.fetchQuery(identityQuery)
    })

    if (error || !workspace) {
      clearProtectedQueries(context.queryClient)
      if (error) {
        throw error
      }
      throw redirect({ to: '/login' })
    }

    if (previousWorkspace && previousWorkspace.id !== workspace.id) {
      clearProtectedQueries(context.queryClient)
      context.queryClient.setQueryData(identityQuery.queryKey, workspace)
    }

    return { personalWorkspace: workspace }
  },
  errorComponent: () => {
    return <p role="alert">Dashboard access could not be confirmed. Reload to try again.</p>
  },
  component: ProtectedLayout,
})

function ProtectedLayout() {
  const { personalWorkspace } = Route.useRouteContext()

  return <WorkspaceLayout profile={personalWorkspace} />
}
