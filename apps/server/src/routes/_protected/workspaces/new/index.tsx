import { useMutation } from '@tanstack/react-query'
import { createFileRoute, Link, notFound, useNavigate } from '@tanstack/react-router'
import {
  DashboardBreadcrumbLink,
  DashboardBreadcrumbs,
} from '../../../../components/dashboard/dashboard-breadcrumbs'
import { WorkspaceNameForm } from '../../../../components/forms/workspace-name-form'
import { PageContent, PageFooter, PageHeader, PageTitle } from '../../../../components/page'
import { Button } from '../../../../components/ui/button'
import { mutationOptions } from '../../../../mutations'

export const Route = createFileRoute('/_protected/workspaces/new/')({
  staticData: { headerBreadcrumbs: CreateWorkspaceBreadcrumbs },
  beforeLoad: ({ context }) => {
    if (!context.personalWorkspace) {
      throw notFound()
    }

    return { personalId: context.personalWorkspace.id }
  },
  component: CreateWorkspace,
})

function CreateWorkspaceBreadcrumbs() {
  return (
    <DashboardBreadcrumbs
      ancestors={<DashboardBreadcrumbLink to="/workspaces">Workspaces</DashboardBreadcrumbLink>}
      current="Create Shared Workspace"
    />
  )
}

function CreateWorkspace() {
  const { personalId } = Route.useRouteContext()
  const navigate = useNavigate()
  const createWorkspaceMutation = useMutation(mutationOptions.workspaces.create(personalId))

  return (
    <main>
      <PageContent>
        <PageHeader>
          <PageTitle>Create Shared Workspace</PageTitle>
        </PageHeader>
        <WorkspaceNameForm
          id="create-workspace"
          name=""
          showShortcutSuggestion
          pending={createWorkspaceMutation.isPending}
          error={createWorkspaceMutation.error?.message}
          onSubmit={(input) => {
            createWorkspaceMutation.mutate(input, {
              onSuccess: ({ id }) => {
                return navigate({
                  to: '/workspaces/$workspaceId',
                  params: { workspaceId: id },
                })
              },
            })
          }}
        />
        <PageFooter>
          <Button variant="outline" render={<Link to="/workspaces" />} nativeButton={false}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="create-workspace"
            disabled={createWorkspaceMutation.isPending}
          >
            {createWorkspaceMutation.isPending ? 'Creating…' : 'Create Shared Workspace'}
          </Button>
        </PageFooter>
      </PageContent>
    </main>
  )
}
