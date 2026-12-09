import { useHydrated, useMatches } from '@tanstack/react-router'
import { cn } from 'cn'
import type { ReactNode } from 'react'
import { ThemeSwitcher } from '../theme-switcher'
import { Separator } from '../ui/separator'
import { SidebarTrigger, useSidebar } from '../ui/sidebar'
import { DashboardBreadcrumbs } from './dashboard-breadcrumbs'

const sectionTitles = new Map([
  ['workspaces', 'Workspaces'],
  ['connections', 'Connections'],
  ['clients', 'Clients'],
  ['skills', 'Skills'],
  ['activity', 'Activity'],
  ['profile', 'Profile'],
  ['settings', 'Settings'],
])

export function DashboardContent({
  id,
  children,
  fullWidth = false,
  edgeToEdge = false,
}: {
  id: string
  children: ReactNode
  fullWidth?: boolean
  edgeToEdge?: boolean
}) {
  const Breadcrumbs = useMatches({
    select: (matches) => {
      // The URL can already point at the destination while the previous page is still visible.
      const section = matches.at(-1)?.pathname.split('/')[1] ?? ''
      return (
        matches.findLast((match) => match.staticData.headerBreadcrumbs)?.staticData
          .headerBreadcrumbs ??
        sectionTitles.get(section) ??
        'Patchbay'
      )
    },
  })
  const { open, openMobile, isMobile } = useSidebar()
  const hydrated = useHydrated()

  return (
    <div
      className={cn(
        'min-w-0 flex-1 bg-background',
        edgeToEdge && 'flex min-h-dvh flex-col lg:h-dvh',
      )}
    >
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-4">
        <SidebarTrigger
          className="-ml-1 shrink-0"
          disabled={!hydrated}
          aria-expanded={isMobile ? openMobile : open}
        />
        <Separator
          orientation="vertical"
          className="shrink-0 data-vertical:h-4 data-vertical:self-auto"
        />
        {typeof Breadcrumbs === 'string' ? (
          <DashboardBreadcrumbs current={Breadcrumbs} />
        ) : (
          <Breadcrumbs />
        )}
        <div className="ml-auto shrink-0 md:hidden">
          <ThemeSwitcher />
        </div>
      </header>
      <div
        id={id}
        className={cn(
          edgeToEdge
            ? 'flex min-h-0 flex-1 flex-col'
            : 'mx-auto space-y-6 px-4 py-6 sm:px-6 lg:px-8 md:py-8',
          !fullWidth && !edgeToEdge && 'max-w-7xl',
        )}
      >
        {children}
      </div>
    </div>
  )
}
