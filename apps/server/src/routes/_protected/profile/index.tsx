import { createFileRoute, notFound } from '@tanstack/react-router'
import { PageHeading } from '../../../components/dashboard/page-heading'
import { Icon } from '../../../components/icon'
import { InvitationsTable } from '../../../components/invitations/invitations-table'
import { PageMain } from '../../../components/page'
import { Button } from '../../../components/ui/button'
import { ProfileDetails } from '../../../components/workspaces/profile-details'
import { modals } from '../../../overlays'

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
    <PageMain>
      <PageHeading title="Profile" />
      <div className="max-w-2xl">
        <ProfileDetails workspace={profile} />
      </div>
      {profile.canInviteAccounts && <InviteAccount key={profile.id} personalId={profile.id} />}
    </PageMain>
  )
}

function InviteAccount({ personalId }: { personalId: string }) {
  return (
    <section aria-labelledby="account-invitations-heading" className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="account-invitations-heading" className="text-lg font-semibold">
          Account invitations
        </h2>
        <Button
          onClick={() => modals.pushModal('createInvitation', { kind: 'account', personalId })}
        >
          <Icon name="plus" data-icon="inline-start" />
          Create account invitation
        </Button>
      </header>
      <InvitationsTable scope={{ kind: 'account', personalId }} />
    </section>
  )
}
