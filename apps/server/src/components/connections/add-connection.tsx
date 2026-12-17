import { useQuery } from '@tanstack/react-query'
import { Link, linkOptions } from '@tanstack/react-router'
import { useState } from 'react'
import { accessibleWorkspaceData } from '../../lib/connection-workspace'
import { queryOptions } from '../../queries'
import { Icon } from '../icon'
import { PageContent, PageDescription, PageHeader, PageTitle } from '../page'
import { ProviderLogo } from '../provider-logo'
import { Button, buttonVariants } from '../ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '../ui/input-group'
import {
  ConnectionDestination,
  useConnectionRoutes,
  useConnectionWorkspace,
} from './connection-workspace'

const pageSize = 24
const bundledAppDetails = new Map<string, { category: string; description: string }>([
  [
    'airtable',
    { category: 'Productivity', description: 'Browse Airtable bases, table schemas, and records.' },
  ],
  [
    'calendar',
    { category: 'Productivity', description: 'Browse your Google calendars and read events.' },
  ],
  [
    'cloudflare',
    {
      category: 'Developer tools',
      description: 'Work with the Cloudflare resources you choose to share.',
    },
  ],
  [
    'github',
    {
      category: 'Developer tools',
      description: 'Work with repositories, issues, and pull requests.',
    },
  ],
  [
    'gmail',
    { category: 'Communication', description: 'Search your Gmail inbox and read messages.' },
  ],
  [
    'google-chat',
    { category: 'Communication', description: 'Browse Google Chat spaces and messages.' },
  ],
  [
    'google-contacts',
    { category: 'Productivity', description: 'Search your contacts and Workspace directory.' },
  ],
  [
    'google-docs',
    { category: 'Productivity', description: 'Read Google Docs text and document structure.' },
  ],
  [
    'google-drive',
    { category: 'Productivity', description: 'Find Google Drive files and read their contents.' },
  ],
  [
    'google-sheets',
    {
      category: 'Productivity',
      description: 'Read spreadsheet metadata, worksheets, and cell ranges.',
    },
  ],
  [
    'google-slides',
    { category: 'Productivity', description: 'Work with Google Slides presentations.' },
  ],
  ['google-tasks', { category: 'Productivity', description: 'Work with tasks and task lists.' }],
  [
    'neon',
    {
      category: 'Developer tools',
      description: 'Explore your Neon Postgres projects with read access.',
    },
  ],
  [
    'notion',
    {
      category: 'Productivity',
      description: 'Access pages and databases in your Notion workspace.',
    },
  ],
  [
    'posthog',
    { category: 'Analytics', description: 'Query PostHog product analytics and project data.' },
  ],
  [
    'railway',
    { category: 'Developer tools', description: 'Connect to your Railway projects and services.' },
  ],
  [
    'slack',
    {
      category: 'Communication',
      description: 'Read channels, direct messages, and threads in Slack.',
    },
  ],
  [
    'stripe',
    {
      category: 'Finance',
      description: 'Connect to Stripe for payments, invoices, and customers.',
    },
  ],
  [
    'supabase',
    {
      category: 'Developer tools',
      description: 'Connect to the database tools for a Supabase project.',
    },
  ],
  [
    'trigger',
    { category: 'Developer tools', description: 'Run Trigger.dev tasks and inspect their logs.' },
  ],
  [
    'vercel',
    { category: 'Developer tools', description: 'Inspect projects, deployments, and build logs.' },
  ],
])

export function AddConnection({
  personalId,
  destinationId,
}: {
  personalId?: string
  destinationId?: string | undefined
} = {}) {
  const scoped = useConnectionWorkspace()
  const scope = scoped ?? (personalId ? { personalId, workspaceId: personalId } : undefined)
  const routes = useConnectionRoutes(destinationId)
  const chooseWorkspace = !!personalId && !destinationId
  const library = useQuery(queryOptions.catalog.library(scope))
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('All apps')
  const [limit, setLimit] = useState(pageSize)
  const apps = (accessibleWorkspaceData(library) ?? []).map((app) => {
    const details = app.origin === 'bundled' ? bundledAppDetails.get(app.providerId) : undefined
    return {
      ...app,
      category: details?.category ?? (app.origin === 'bundled' ? 'Other' : 'Custom apps'),
      description: details?.description ?? app.summary,
    }
  })
  const groups = ['All apps', ...new Set(apps.map((app) => app.category).sort())]
  const term = search.trim().toLowerCase()
  const matches = apps
    .filter(
      (app) =>
        (category === 'All apps' || app.category === category) &&
        [app.name, app.description, app.summary, app.category]
          .join(' ')
          .toLowerCase()
          .includes(term),
    )
    .sort((a, b) => Number(b.available) - Number(a.available) || a.name.localeCompare(b.name))
  const custom = chooseWorkspace
    ? linkOptions({ to: '/connections/new/destination', search: { kind: 'mcp' } })
    : routes.mcp()
  return (
    <PageContent>
      <PageHeader>
        <ConnectionDestination />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PageTitle>Add connection</PageTitle>
          <Link {...custom} className={buttonVariants({ variant: 'outline' })}>
            <Icon name="plus" data-icon="inline-start" />
            Add MCP server
          </Link>
        </div>
        <PageDescription>Choose an app to connect to your workspace.</PageDescription>
      </PageHeader>
      <div className="space-y-3">
        <InputGroup className="max-w-xl bg-card">
          <InputGroupAddon>
            <Icon name="search" />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            aria-label="Search apps"
            placeholder="Search apps by name or what they do…"
            value={search}
            onChange={(event) => {
              setLimit(pageSize)
              setSearch(event.target.value)
            }}
          />
        </InputGroup>
        <fieldset className="flex flex-wrap gap-1.5" aria-label="App categories">
          {groups.map((group) => (
            <Button
              key={group}
              size="sm"
              variant={category === group ? 'secondary' : 'ghost'}
              aria-pressed={category === group}
              onClick={() => {
                setLimit(pageSize)
                setCategory(group)
              }}
            >
              {group}
            </Button>
          ))}
        </fieldset>
      </div>
      {library.isPending && <p role="status">Loading apps…</p>}
      {library.error && (
        <div role="alert">
          Apps could not be loaded.{' '}
          <Button variant="outline" onClick={() => void library.refetch()}>
            Retry
          </Button>
        </div>
      )}
      <div className="@container has-[>ul:empty]:hidden">
        <ul aria-label="Apps" className="grid gap-3 @xl:grid-cols-2 @4xl:grid-cols-3">
          {matches.slice(0, limit).map((app) => {
            const selection = { provider: app.providerId, origin: app.origin, setup: app.setupId }
            const target = chooseWorkspace
              ? linkOptions({
                  to: '/connections/new/destination',
                  search: { kind: 'app', ...selection },
                })
              : routes.app(selection)
            const source =
              app.origin === 'bundled'
                ? 'Built-in'
                : app.origin === 'local'
                  ? 'Custom app'
                  : 'Configured catalog'
            const tools =
              app.profile === 'openapi-json-v1'
                ? 'API tools'
                : app.origin === 'bundled'
                  ? 'Official MCP'
                  : 'MCP'
            const authentication =
              app.authentication === 'oauth-code'
                ? 'Connect with your account'
                : app.authentication === 'none'
                  ? 'No sign-in required'
                  : 'Token or API key'
            const card =
              'flex h-full min-w-0 flex-col overflow-hidden rounded-xl border bg-card text-card-foreground'
            const content = (
              <>
                <div className="flex-1 space-y-3 p-4">
                  <div className="flex items-center gap-3">
                    <ProviderLogo
                      providerId={app.origin === 'bundled' ? app.providerId : undefined}
                      name={app.name}
                      className="size-10 rounded-lg"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold [overflow-wrap:anywhere]">{app.name}</p>
                      <p className="text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">
                        {app.multipleSetups && `${app.setupId} · `}
                        {source}
                        {app.available && ` · ${tools}`}
                      </p>
                    </div>
                  </div>
                  <p className="text-sm leading-5 text-muted-foreground [overflow-wrap:anywhere]">
                    {app.description}
                  </p>
                </div>
                <div className="flex min-h-13 items-center justify-between gap-3 border-t bg-muted/35 px-4 py-2.5">
                  <p className="text-xs leading-4 text-muted-foreground">
                    {app.available ? authentication : 'Unavailable on this installation'}
                  </p>
                  {app.available && (
                    <span
                      aria-hidden="true"
                      className={buttonVariants({
                        variant: 'outline',
                        size: 'sm',
                        className:
                          'shadow-none group-hover:bg-background group-hover:text-foreground',
                      })}
                    >
                      Set up
                    </span>
                  )}
                </div>
              </>
            )

            return (
              <li key={JSON.stringify(selection)} className="min-w-0">
                {app.available ? (
                  <Link
                    {...target}
                    aria-label={
                      app.origin === 'bundled'
                        ? app.name
                        : `${app.name} (${source.toLowerCase()})${app.multipleSetups ? ` · ${app.setupId}` : ''}`
                    }
                    className={`group ${card} transition-colors hover:border-foreground/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring`}
                  >
                    {content}
                  </Link>
                ) : (
                  <article className={card}>{content}</article>
                )}
              </li>
            )
          })}
        </ul>
      </div>
      {matches.length > limit && (
        <Button variant="outline" onClick={() => setLimit(limit + pageSize)}>
          Show more apps ({matches.length - limit} remaining)
        </Button>
      )}
      {!library.isPending && !library.error && matches.length === 0 && (
        <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
          No apps match your search.{' '}
          <Button
            variant="link"
            onClick={() => {
              setSearch('')
              setCategory('All apps')
            }}
          >
            Clear filters
          </Button>
        </p>
      )}
      {!scope && (
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground">Advanced</summary>
          <Link
            {...routes.mcp(true)}
            className={buttonVariants({ variant: 'outline', className: 'mt-3' })}
          >
            Advanced connection setup
          </Link>
        </details>
      )}
    </PageContent>
  )
}
