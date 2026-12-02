import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'
import { Icon } from '../../components/icon'
import { ThemeSwitcher } from '../../components/theme-switcher'
import { queryOptions } from '../../queries'

export const Route = createFileRoute('/_public')({
  beforeLoad: async ({ context, location }) => {
    const path = location.pathname.replace(/\/$/, '') || '/'
    if (
      !['/', '/login', '/setup', '/setup/confirm', '/recovery', '/recovery/confirm'].includes(path)
    ) {
      return
    }

    const status = await context.queryClient.ensureQueryData(queryOptions.installation.status())
    if (status.signupsEnabled === undefined) {
      return
    }

    const workspace = await context.queryClient.fetchQuery(queryOptions.identity.workspace())
    if (workspace) {
      throw redirect({ to: '/connections' })
    }
    if (path !== '/login') {
      throw redirect({ to: '/login' })
    }
  },
  component: PublicLayout,
})

function PublicLayout() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-12">
      <header className="mb-12 flex flex-wrap items-start justify-between gap-4 border-b pb-6">
        <div>
          <p className="flex items-center gap-2 text-lg font-semibold">
            <Icon name="cable" className="size-5 text-primary" />
            Patchbay
          </p>
          <p className="text-sm text-muted-foreground">Your connections, shared on your terms.</p>
        </div>
        <ThemeSwitcher />
      </header>
      <Outlet />
    </div>
  )
}
