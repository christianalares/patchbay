import { useMutation } from '@tanstack/react-query'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { WorkspaceNameForm } from '../../../../components/forms/workspace-name-form'
import { WorkspaceShortcutPrefixForm } from '../../../../components/forms/workspace-shortcut-prefix-form'
import { PageMain } from '../../../../components/page'
import { Button } from '../../../../components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '../../../../components/ui/card'
import { ProfileDetails } from '../../../../components/workspaces/profile-details'
import { WorkspaceHeading } from '../../../../components/workspaces/workspace-heading'
import { WorkspaceMembers } from '../../../../components/workspaces/workspace-members'
import { WorkspacePeopleToolbar } from '../../../../components/workspaces/workspace-people-toolbar'
import { RequestResultError } from '../../../../lib/request-result'
import { mutationOptions } from '../../../../mutations'
import type { QueryOutput } from '../../../../queries'

export const Route = createFileRoute('/_protected/workspaces/$workspaceId/')({
  component: Workspace,
})

function Workspace() {
  const { personalId, personalWorkspace, selectedWorkspace } = Route.useRouteContext()
  return (
    <PageMain>
      <WorkspaceHeading workspace={selectedWorkspace} />
      {selectedWorkspace.kind === 'shared' && (
        <SharedWorkspace
          key={selectedWorkspace.id}
          personalId={personalId}
          workspace={selectedWorkspace}
        />
      )}
      {selectedWorkspace.kind === 'personal' && personalWorkspace && (
        <ProfileDetails workspace={personalWorkspace} />
      )}
    </PageMain>
  )
}

function SharedWorkspace({
  personalId,
  workspace,
}: {
  personalId: string
  workspace: Extract<QueryOutput['workspaces']['inspect'], { kind: 'shared' }>
}) {
  const router = useRouter()
  const renameWorkspaceMutation = useMutation(mutationOptions.workspaces.rename(personalId))
  const editShortcutPrefixMutation = useMutation(
    mutationOptions.workspaces.editShortcutPrefix(personalId),
  )
  const canAdminister = workspace.capabilities.administration && workspace.role !== 'member'
  const scope = { personalId, workspaceId: workspace.id }

  return (
    <>
      <section aria-labelledby="workspace-members-heading" className="min-w-0 space-y-4">
        <h2 id="workspace-members-heading" className="text-lg font-semibold">
          Workspace members
        </h2>
        <WorkspacePeopleToolbar
          scope={scope}
          name={workspace.name}
          role={workspace.role}
          view="members"
        />
        <WorkspaceMembers scope={scope} />
      </section>
      {canAdminister && (
        <Card>
          <CardHeader>
            <CardTitle>Workspace settings</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <WorkspaceNameForm
              key={workspace.name}
              id="rename-workspace"
              name={workspace.name}
              pending={renameWorkspaceMutation.isPending}
              error={renameWorkspaceMutation.error?.message}
              onSubmit={(input) => {
                renameWorkspaceMutation.mutate(
                  { ...input, id: workspace.id },
                  {
                    onSuccess: () => router.invalidate(),
                    onError: (error) => {
                      if (
                        error instanceof RequestResultError &&
                        error.code === 'WORKSPACE_UNAVAILABLE'
                      ) {
                        void router.invalidate()
                      }
                    },
                  },
                )
              }}
            />
            <Button
              type="submit"
              form="rename-workspace"
              disabled={renameWorkspaceMutation.isPending}
            >
              {renameWorkspaceMutation.isPending ? 'Saving…' : 'Save Workspace name'}
            </Button>
            <WorkspaceShortcutPrefixForm
              id="edit-shortcut-prefix"
              prefix={workspace.shortcutPrefix ?? ''}
              pending={editShortcutPrefixMutation.isPending}
              error={editShortcutPrefixMutation.error?.message}
              onSubmit={(input, onSaved) => {
                editShortcutPrefixMutation.mutate(
                  { ...input, id: workspace.id },
                  {
                    onSuccess: (saved) => {
                      onSaved(saved.shortcutPrefix)

                      return router.invalidate()
                    },
                    onError: (error) => {
                      if (
                        error instanceof RequestResultError &&
                        error.code === 'WORKSPACE_UNAVAILABLE'
                      ) {
                        void router.invalidate()
                      }
                    },
                  },
                )
              }}
            />
            <Button
              type="submit"
              form="edit-shortcut-prefix"
              disabled={editShortcutPrefixMutation.isPending}
            >
              {editShortcutPrefixMutation.isPending ? 'Saving…' : 'Save Shortcut Prefix'}
            </Button>
          </CardContent>
        </Card>
      )}
    </>
  )
}
