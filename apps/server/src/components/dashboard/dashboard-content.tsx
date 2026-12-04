import { Link } from '@tanstack/react-router'
import { cn } from 'cn'
import type { ReactNode } from 'react'
import { ThemeSwitcher } from '../theme-switcher'
import { SidebarTrigger } from '../ui/sidebar'

export function DashboardContent({
  id,
  children,
  fullWidth = false,
}: {
  id: string
  children: ReactNode
  fullWidth?: boolean
}) {
  return (
    <div className="min-w-0 flex-1 bg-background">
      <header className="flex h-14 items-center gap-3 border-b px-4 md:hidden">
        <SidebarTrigger />
        <Link to="/connections" className="font-semibold">
          Patchbay
        </Link>
        <div className="ml-auto">
          <ThemeSwitcher />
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
