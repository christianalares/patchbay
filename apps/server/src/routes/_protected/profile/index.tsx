import { useMutation } from '@tanstack/react-query'
import { createFileRoute, notFound } from '@tanstack/react-router'
import { AccountInvitationForm } from '../../../components/forms/account-invitation-form'
import { InvitationsTable } from '../../../components/invitations/invitations-table'
import { Button } from '../../../components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/card'
import { ProfileDetails } from '../../../components/workspaces/profile-details'
import { mutationOptions } from '../../../mutations'

export const Route = createFileRoute('/_protected/profile/')({
  beforeLoad: ({ context }) => {
    if (!context.personalWorkspace) {
      throw notFound()
    }
    return { profile: context.personalWorkspace }
  },
  component: Profile,
})

function Profile() {
  const { profile } = Route.useRouteContext()
  return (
    <main className="min-w-0 max-w-6xl">
      <h1 className="text-3xl font-semibold tracking-tight">Profile</h1>
      <div className="max-w-2xl">
        <ProfileDetails workspace={profile} />
      </div>
      {profile.canInviteAccounts && <InviteAccount key={profile.id} personalId={profile.id} />}
    </main>
  )
}

function InviteAccount({ personalId }: { personalId: string }) {
  const inviteAccountMutation = useMutation(mutationOptions.identity.inviteAccount(personalId))
  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle>Invite someone to Patchbay</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Each link lets one person sign up and get a Personal Workspace. Leave the email blank to
          let anyone with the link use it.
        </p>
        <AccountInvitationForm
          id="invite-account"
          pending={inviteAccountMutation.isPending}
          error={inviteAccountMutation.error?.message}
          onSubmit={(input) => inviteAccountMutation.mutate(input)}
        />
        <Button type="submit" form="invite-account" disabled={inviteAccountMutation.isPending}>
          {inviteAccountMutation.isPending ? 'Creating…' : 'Create account invitation'}
        </Button>
      </CardContent>
      <InvitationsTable
        scope={{ kind: 'account', personalId }}
        latestInvitationId={inviteAccountMutation.data?.invitationId}
      />
    </Card>
  )
}
