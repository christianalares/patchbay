import { useMutation } from '@tanstack/react-query'
import { createFileRoute, notFound } from '@tanstack/react-router'
import { AccountInvitationForm } from '../../../components/forms/account-invitation-form'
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
    <main className="max-w-2xl">
      <h1 className="text-3xl font-semibold tracking-tight">Profile</h1>
      <ProfileDetails workspace={profile} />
      {profile.canInviteAccounts && <InviteAccount />}
    </main>
  )
}

function InviteAccount() {
  const invite = useMutation(mutationOptions.identity.inviteAccount())
  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle>Invite someone to Patchbay</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          They’ll get a Personal Workspace when they sign in.
        </p>
        <AccountInvitationForm
          id="invite-account"
          pending={invite.isPending}
          error={invite.error?.message}
          onSubmit={(input) => invite.mutate(input)}
        />
        <Button type="submit" form="invite-account" disabled={invite.isPending}>
          {invite.isPending ? 'Creating…' : 'Create account invitation'}
        </Button>
        {invite.data && (
          <p role="status">
            Invited {invite.data.email}. Share {new URL('/login', window.location.origin).href} with
            them. They have seven days to sign in.
          </p>
        )}
      </CardContent>
    </Card>
  )
}
