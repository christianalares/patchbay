import { useMutation } from '@tanstack/react-query'
import { Link, Outlet, useHydrated, useLocation, useMatches } from '@tanstack/react-router'
import { mutationOptions } from '../../mutations'
import type { QueryOutput } from '../../queries'
import { DashboardContent } from '../dashboard/dashboard-content'
import { QueryError } from '../dashboard/query-state'
import { Icon } from '../icon'
import { PatchbayLogo } from '../patchbay-logo'
import { ThemeSwitcher } from '../theme-switcher'
import { Button } from '../ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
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
  useSidebar,
} from '../ui/sidebar'

declare module '@tanstack/react-router' {
  interface StaticDataRouteOption {
    workspaceFullWidth?: boolean
    workspaceEdgeToEdge?: boolean
  }
}

type Profile = NonNullable<QueryOutput['identity']['workspace']>
const navigation = [
  { to: '/workspaces', label: 'Workspaces', icon: 'workspaces' },
  { to: '/connections', label: 'Connections', icon: 'plug' },
  { to: '/skills', label: 'Skills', icon: 'bookOpen' },
  { to: '/clients', label: 'Clients', icon: 'terminal' },
  { to: '/activity', label: 'Activity', icon: 'activity' },
] as const

export function WorkspaceLayout({ profile }: { profile: Profile }) {
  const fullWidth = useMatches({
    select: (matches) => matches.some(({ staticData }) => staticData.workspaceFullWidth),
  })
  const edgeToEdge = useMatches({
    select: (matches) => matches.some(({ staticData }) => staticData.workspaceEdgeToEdge),
  })

  return (
    <SidebarProvider>
      <a
        href="#workspace-content"
        className="sr-only z-50 rounded-md bg-foreground p-3 text-background focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to content
      </a>
      <WorkspaceSidebar profile={profile} />
      <DashboardContent id="workspace-content" fullWidth={fullWidth} edgeToEdge={edgeToEdge}>
        <Outlet />
      </DashboardContent>
    </SidebarProvider>
  )
}

function WorkspaceSidebar({ profile }: { profile: Profile }) {
  const { isMobile, setOpenMobile } = useSidebar()
  const { pathname } = useLocation()
  const hydrated = useHydrated()
  const logout = useMutation(mutationOptions.identity.logout())
  const activeSection = pathname.includes('/connections') ? '/connections' : pathname
  const closeMobile = () => setOpenMobile(false)

  return (
    <Sidebar collapsible="offcanvas" className="border-r">
      <SidebarHeader className="px-5 py-6">
        <Link
          to="/connections"
          onClick={closeMobile}
          className="flex items-center gap-2.5 font-semibold tracking-tight"
        >
          <span className="grid size-8 place-items-center rounded-lg border bg-background">
            <PatchbayLogo className="size-4" />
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
        <Popover key={pathname}>
          <PopoverTrigger
            disabled={!hydrated}
            aria-label={`Account menu for ${profile.githubLogin}`}
            className="flex w-full items-center gap-2.5 rounded-lg p-2 text-left hover:bg-sidebar-accent aria-expanded:bg-sidebar-accent"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-lg border bg-background font-semibold">
              {profile.githubLogin.slice(0, 1).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm font-medium">
              {profile.githubLogin}
            </span>
            <Icon name="chevronsUpDown" className="size-4 text-muted-foreground" />
          </PopoverTrigger>
          <PopoverContent
            side={isMobile ? 'top' : 'right'}
            align={isMobile ? 'start' : 'end'}
            sideOffset={isMobile ? 6 : 16}
            aria-label="Account menu"
            className="w-56 max-w-(--available-width) gap-1 rounded-lg p-1.5"
          >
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
          </PopoverContent>
        </Popover>
      </SidebarFooter>
    </Sidebar>
  )
}
