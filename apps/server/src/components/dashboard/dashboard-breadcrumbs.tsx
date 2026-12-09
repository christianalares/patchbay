import { createLink } from '@tanstack/react-router'
import { Children, type ComponentPropsWithRef, type ComponentType, type ReactElement } from 'react'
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

export const DashboardBreadcrumbLink = createLink(function AncestorLink(
  props: ComponentPropsWithRef<'a'>,
) {
  // The destination can be active while the breadcrumb still describes the rendered page.
  return <BreadcrumbLink {...props} className="truncate" aria-current="false" />
})

export function DashboardBreadcrumbs({
  ancestors,
  current,
}: {
  ancestors?: ReactElement | ReactElement[]
  current: string
}) {
  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap">
        {Children.map(ancestors, (ancestor) => {
          return (
            <>
              <BreadcrumbItem className="min-w-0">{ancestor}</BreadcrumbItem>
              <BreadcrumbSeparator className="shrink-0" />
            </>
          )
        })}
        <BreadcrumbItem className="min-w-0">
          <BreadcrumbPage className="truncate">{current}</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  )
}
