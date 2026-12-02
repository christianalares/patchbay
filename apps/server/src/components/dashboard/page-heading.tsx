import type { ReactNode } from 'react'
import { PageDescription, PageHeader, PageTitle } from '../page'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '../ui/breadcrumb'

export function PageHeading({
  title,
  description,
  section,
  actions,
  badge,
}: {
  title: string
  description?: ReactNode
  section?: string
  actions?: ReactNode
  badge?: ReactNode
}) {
  return (
    <PageHeader>
      {section && (
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>{section}</BreadcrumbItem>
            <BreadcrumbSeparator>/</BreadcrumbSeparator>
            <BreadcrumbItem>
              <BreadcrumbPage>{title}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <PageTitle focusOnMount={false}>{title}</PageTitle>
          {badge}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {description && <PageDescription>{description}</PageDescription>}
    </PageHeader>
  )
}
