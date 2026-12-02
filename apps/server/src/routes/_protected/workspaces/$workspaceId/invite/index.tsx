import { assignableInvitationRoles } from '@patchbay/contracts'
import { useMutation } from '@tanstack/react-query'
import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import { WorkspaceInvitationForm } from '../../../../../components/forms/workspace-invitation-form'
import { InvitationsTable } from '../../../../../components/invitations/invitations-table'
import { PageContent, PageFooter, PageHeader, PageTitle } from '../../../../../components/page'
import { Button } from '../../../../../components/ui/button'
import type { ConnectionWorkspace } from '../../../../../lib/connection-workspace'
import { mutationOptions } from '../../../../../mutations'

export const Route = createFileRoute('/_protected/workspaces/$workspaceId/invite/')({
  beforeLoad: ({ context }) => {
    const { selectedWorkspace, personalId } = context
    const roles =
      selectedWorkspace.kind === 'shared' ? assignableInvitationRoles(selectedWorkspace.role) : []

    if (roles.length === 0) {
      throw notFound()
    }

    const scope = { personalId, workspaceId: selectedWorkspace.id }

    return { inviterWorkspace: selectedWorkspace, roles, scope }
  },
  component: InviteMember,
})

function InviteMember() {
  const { inviterWorkspace, roles, scope } = Route.useRouteContext()

  return (
    <InvitationEditor
      key={`${scope.personalId}:${scope.workspaceId}`}
      workspace={inviterWorkspace}
      roles={roles}
      scope={scope}
    />
  )
}

function InvitationEditor({
  workspace,
  roles,
  scope,
}: {
  workspace: ReturnType<typeof Route.useRouteContext>['inviterWorkspace']
  roles: ReturnType<typeof Route.useRouteContext>['roles']
  scope: ConnectionWorkspace
}) {
  const issueInvitationMutation = useMutation(mutationOptions.invitations.issue(scope))
  const issued = issueInvitationMutation.data

  return (
    <main>
      <PageContent>
        <PageHeader>
          <PageTitle>Invite member</PageTitle>
          <p className="text-sm text-muted-foreground">{workspace.name}</p>
        </PageHeader>
        {issued ? (
          <p role="status" className="text-sm text-muted-foreground">
            Invitation created. Copy the link below to share it.
          </p>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Leave the email blank to let anyone with the link use it once.
            </p>
            <WorkspaceInvitationForm
              id="workspace-invitation"
              roles={roles}
              scope={scope}
              pending={issueInvitationMutation.isPending}
              error={issueInvitationMutation.error?.message}
              onSubmit={(input) => issueInvitationMutation.mutate(input)}
            />
          </div>
        )}
        <PageFooter>
          <Link
            to="/workspaces/$workspaceId"
            params={{ workspaceId: workspace.id }}
            className="text-sm font-medium underline underline-offset-4"
          >
            Back to Workspace
          </Link>
          {issued ? (
            <Button
              onClick={() => {
                issueInvitationMutation.reset()
              }}
            >
              Create another invitation
            </Button>
          ) : (
            <Button
              type="submit"
              form="workspace-invitation"
              disabled={issueInvitationMutation.isPending}
            >
              {issueInvitationMutation.isPending ? 'Creating…' : 'Create invitation'}
            </Button>
          )}
        </PageFooter>
        <section aria-label="Invitation history" className="mt-8 min-w-0 space-y-3">
          <h2 className="text-lg font-semibold">Invitation history</h2>
          <InvitationsTable
            scope={{ kind: 'workspace', ...scope }}
            latestInvitationId={issued?.invitationId}
          />
        </section>
      </PageContent>
    </main>
  )
}
