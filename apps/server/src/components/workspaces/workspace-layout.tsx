import { useMutation } from '@tanstack/react-query'
import { Link, Outlet, useHydrated, useLocation } from '@tanstack/react-router'
import { mutationOptions } from '../../mutations'
import type { QueryOutput } from '../../queries'
import { QueryError } from '../dashboard/query-state'
import { Icon } from '../icon'
import { ThemeSwitcher } from '../theme-switcher'
import { Button } from '../ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from '../ui/sidebar'

type Profile = NonNullable<QueryOutput['identity']['workspace']>
const navigation = [
  { to: '/workspaces', label: 'Workspaces', icon: 'workspaces' },
  { to: '/connections', label: 'Connections', icon: 'plug' },
  { to: '/clients', label: 'Clients', icon: 'terminal' },
  { to: '/activity', label: 'Activity', icon: 'activity' },
] as const

export function WorkspaceLayout({ profile }: { profile: Profile }) {
  return (
    <SidebarProvider>
      <a
        href="#workspace-content"
        className="sr-only z-50 rounded-md bg-foreground p-3 text-background focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to content
      </a>
      <WorkspaceSidebar profile={profile} />
      <div className="min-w-0 flex-1 bg-background">
        <header className="flex h-14 items-center gap-3 border-b px-4 md:hidden">
          <SidebarTrigger />
          <span className="font-semibold">Patchbay</span>
          <div className="ml-auto">
            <ThemeSwitcher />
          </div>
        </header>
        <div id="workspace-content" className="mx-auto max-w-6xl px-6 py-8 md:py-12">
          <Outlet />
        </div>
      </div>
    </SidebarProvider>
  )
}

function WorkspaceSidebar({ profile }: { profile: Profile }) {
  const { setOpenMobile } = useSidebar()
  const { pathname } = useLocation()
  const hydrated = useHydrated()
  const logout = useMutation(mutationOptions.identity.logout())
  const activeSection = pathname.includes('/bots')
    ? '/clients'
    : pathname.includes('/connections')
      ? '/connections'
      : pathname
  const closeMobile = () => setOpenMobile(false)

  return (
    <Sidebar collapsible="offcanvas" className="border-r">
      <SidebarHeader className="px-5 pb-6 pt-6">
        <Link
          to="/connections"
          onClick={closeMobile}
          className="flex items-center gap-2.5 font-semibold tracking-tight"
        >
          <span className="grid size-8 place-items-center rounded-lg border bg-background">
            <Icon name="cable" className="size-4" />
          </span>
          Patchbay
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label="Main navigation">
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                {navigation.map(({ to, label, icon }) => {
                  const active = activeSection.startsWith(to)
                  return (
                    <SidebarMenuItem key={to}>
                      <SidebarMenuButton
                        className="h-9 gap-3"
                        isActive={active}
                        render={
                          <Link
                            to={to}
                            onClick={closeMobile}
                            aria-current={active ? 'page' : undefined}
                          />
                        }
                      >
                        <Icon name={icon} />
                        <span>{label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  )
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </nav>
      </SidebarContent>
      <SidebarFooter className="border-t p-3">
        {logout.error && (
          <QueryError title="Sign out could not be confirmed" message={logout.error.message} />
        )}
        <Collapsible key={pathname} className="flex flex-col-reverse gap-1">
          <CollapsibleTrigger
            disabled={!hydrated}
            aria-label={`Account menu for ${profile.githubLogin}`}
            className="flex w-full items-center gap-2.5 rounded-lg p-2 text-left hover:bg-sidebar-accent"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-lg border bg-background font-semibold">
              {profile.githubLogin.slice(0, 1).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm font-medium">
              {profile.githubLogin}
            </span>
            <Icon name="chevronsUpDown" className="size-4 text-muted-foreground" />
          </CollapsibleTrigger>
          <CollapsibleContent className="space-y-1 rounded-lg border bg-card p-1.5">
            <Link
              to="/profile"
              onClick={closeMobile}
              className="flex items-center gap-2 rounded-md p-2 text-sm hover:bg-muted"
            >
              <Icon name="user" className="size-4" />
              Profile
            </Link>
            <div className="flex items-center justify-between gap-2 px-2 py-1 text-xs">
              Appearance <ThemeSwitcher />
            </div>
            <Button
              className="w-full justify-start"
              variant="ghost"
              disabled={logout.isPending}
              onClick={() =>
                logout.mutate(undefined, { onSuccess: () => window.location.assign('/login') })
              }
            >
              <Icon name="logout" />
              {logout.isPending ? 'Signing out…' : 'Sign out'}
            </Button>
          </CollapsibleContent>
        </Collapsible>
      </SidebarFooter>
    </Sidebar>
  )
}
