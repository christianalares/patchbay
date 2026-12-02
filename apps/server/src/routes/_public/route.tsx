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
    const hosted = status.setup === 'not-applicable'
    if (path === '/login' && status.mode === 'collaborative' && !status.githubConfigured) {
      throw redirect({ to: '/setup' })
    }
    if (!hosted && (status.mode !== 'collaborative' || path !== '/')) {
      return
    }

    const workspace = await context.queryClient.fetchQuery(queryOptions.identity.workspace())
    if (workspace) {
      throw redirect({ to: '/connections' })
    }
    if (!hosted && status.setup === 'required') {
      throw redirect({ to: '/setup' })
    }
    if (path !== '/login') {
      throw redirect({ to: '/login' })
    }
  },
  component: PublicLayout,
})

function PublicLayout() {
  return (
    <div className="mx-auto min-h-svh max-w-5xl px-5 py-5 sm:px-8 sm:py-7">
      <header className="mb-12 flex items-center justify-between gap-4">
        <p className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <Icon name="cable" className="size-5" />
          Patchbay
        </p>
        <ThemeSwitcher />
      </header>
      <div className="mx-auto max-w-3xl">
        <Outlet />
      </div>
    </div>
  )
}
