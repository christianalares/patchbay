import { createFileRoute, notFound } from '@tanstack/react-router'
import { ProfileDetails } from '../../../components/workspaces/profile-details'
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
    </main>
  )
}
