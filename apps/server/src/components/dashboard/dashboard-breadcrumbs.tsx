import type { ComponentType, ReactElement } from 'react'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '../ui/breadcrumb'

declare module '@tanstack/react-router' {
  interface StaticDataRouteOption {
    headerBreadcrumbs?: ComponentType
  }
}

export function DashboardBreadcrumbs({
  parent,
  current,
}: {
  parent?: ReactElement
  current: string
}) {
  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap">
        {parent && (
          <>
            <BreadcrumbItem className="shrink-0">
              <BreadcrumbLink render={parent} />
            </BreadcrumbItem>
            <BreadcrumbSeparator className="shrink-0" />
          </>
        )}
        <BreadcrumbItem className="min-w-0">
          <BreadcrumbPage className="truncate">{current}</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  )
}
