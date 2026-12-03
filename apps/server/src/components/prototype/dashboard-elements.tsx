import { tryCatch } from '@patchbay/utils'
import { Link } from '@tanstack/react-router'
import { cn } from 'cn'
import { type ReactNode, useState } from 'react'
import { Icon } from '../icon'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { Card, CardContent } from '../ui/card'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import type { AccessMode, Client, DashboardSearch, Outcome } from './dashboard-data'

export function DraftLink({
  search,
  children,
  className,
  ...props
}: {
  search: DashboardSearch
  children?: ReactNode
  className?: string
  'aria-label'?: string
  'aria-current'?: 'page' | undefined
}) {
  return (
    <Link to="/prototype/dashboard" search={search} className={className} {...props}>
      {children}
    </Link>
  )
}

export function OutcomeBadge({ outcome }: { outcome: Outcome }) {
  return (
    <Badge
      variant={outcome === 'Success' ? 'success' : outcome === 'Denied' ? 'destructive' : 'warning'}
    >
      {outcome}
    </Badge>
  )
}

export function AccessBadge({ mode }: { mode: AccessMode }) {
  return (
    <Badge
      variant={
        mode === 'All tools'
          ? 'success'
          : mode === 'Read-only'
            ? 'info'
            : mode === 'Selected tools'
              ? 'warning'
              : 'muted'
      }
    >
      {mode}
    </Badge>
  )
}

export function ClientLabel({ client }: { client: Client }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="prototype-avatar" data-tone={client.tone}>
        {client.initials}
      </span>
      <span>{client.name}</span>
    </span>
  )
}

export function ToolMeter({
  tools,
  allowed,
  blocked,
}: {
  tools: readonly string[]
  allowed: number
  blocked: number
}) {
  return (
    <span
      className="inline-flex items-center gap-3"
      role="img"
      aria-label={`${allowed} of ${tools.length} tools enabled, ${blocked} blocked`}
    >
      <span className="flex gap-0.5" aria-hidden="true">
        {tools.map((tool, index) => {
          return (
            <span
              key={tool}
              className="prototype-tool-segment"
              data-state={
                index < allowed ? 'enabled' : index >= tools.length - blocked ? 'blocked' : 'off'
              }
            />
          )
        })}
      </span>
      <span className="font-mono text-muted-foreground">
        {allowed}/{tools.length}
      </span>
    </span>
  )
}

export function MetricCard({
  label,
  children,
  className,
}: {
  label: string
  children: ReactNode
  className?: string
}) {
  return (
    <Card className={cn('prototype-metric', className)}>
      <CardContent>
        <p className="mb-2 text-xs text-muted-foreground">{label}</p>
        <div className="flex min-h-6 items-center gap-2">{children}</div>
      </CardContent>
    </Card>
  )
}

export function SectionHeading({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <div>
        <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
        {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  )
}

export function PageHeading({
  title,
  description,
  section = 'Workspace',
  active = false,
  actions,
}: {
  title: string
  description: string
  section?: string
  active?: boolean
  actions?: ReactNode
}) {
  return (
    <header className="prototype-page-heading">
      <p className="mb-2.5 text-xs text-muted-foreground">
        <span className="opacity-70">{section}</span>
        <span className="mx-1.5">/</span>
        {title}
      </p>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-[22px] leading-tight font-semibold tracking-tight">{title}</h1>
            {active && <Badge variant="success">Active</Badge>}
          </div>
          <p className="mt-2 text-[13px] text-muted-foreground">{description}</p>
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </header>
  )
}

export function CopyButton({
  value,
  label = 'Copy MCP endpoint',
}: {
  value: string
  label?: string
}) {
  const [message, setMessage] = useState('')

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={label}
            onClick={async () => {
              const [error] = await tryCatch(() => {
                return navigator.clipboard.writeText(value)
              })
              setMessage(error ? 'Copy unavailable. Select the address to copy it.' : 'Copied')
            }}
          />
        }
      >
        <Icon name={message === 'Copied' ? 'check' : 'copy'} />
      </TooltipTrigger>
      <TooltipContent>
        <span role="status">{message || label}</span>
      </TooltipContent>
    </Tooltip>
  )
}
