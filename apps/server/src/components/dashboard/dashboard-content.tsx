import { Link, useHydrated, useMatches } from '@tanstack/react-router'
import { cn } from 'cn'
import type { ReactNode } from 'react'
import { ThemeSwitcher } from '../theme-switcher'
import { Separator } from '../ui/separator'
import { SidebarTrigger, useSidebar } from '../ui/sidebar'

export function DashboardContent({
  id,
  children,
  fullWidth = false,
}: {
  id: string
  children: ReactNode
  fullWidth?: boolean
}) {
  const Breadcrumbs = useMatches({
    select: (matches) =>
      matches.findLast((match) => match.staticData.headerBreadcrumbs)?.staticData.headerBreadcrumbs,
  })
  const { open, openMobile, isMobile } = useSidebar()
  const hydrated = useHydrated()

  return (
    <div className="min-w-0 flex-1 bg-background">
      <header className={cn('border-b', !Breadcrumbs && open && 'md:hidden')}>
        <div
          className={cn(
            'mx-auto flex h-14 items-center gap-2 px-4 sm:px-6 lg:px-8',
            !fullWidth && 'max-w-7xl',
          )}
        >
          <SidebarTrigger
            className="-ml-1 shrink-0"
            disabled={!hydrated}
            aria-expanded={isMobile ? openMobile : open}
          />
          {Breadcrumbs ? (
            <>
              <Separator
                orientation="vertical"
                className="data-vertical:h-4 data-vertical:self-auto"
              />
              <Breadcrumbs />
            </>
          ) : (
            <Link to="/connections" className="font-semibold md:hidden">
              Patchbay
            </Link>
          )}
          <div className="ml-auto shrink-0 md:hidden">
            <ThemeSwitcher />
          </div>
        </div>
      </header>
      <div
        id={id}
        className={cn(
          'mx-auto space-y-6 px-4 py-6 sm:px-6 lg:px-8 md:py-8',
          !fullWidth && 'max-w-7xl',
        )}
      >
        {children}
      </div>
    </div>
  )
}
