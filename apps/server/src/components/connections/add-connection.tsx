import { useQuery } from '@tanstack/react-query'
import { Link, linkOptions } from '@tanstack/react-router'
import { useState } from 'react'
import { queryOptions } from '../../queries'
import { Icon } from '../icon'
import { PageContent, PageDescription, PageHeader, PageTitle } from '../page'
import { ProviderLogo } from '../provider-logo'
import { Button, buttonVariants } from '../ui/button'
import { Input } from '../ui/input'
import {
  ConnectionDestination,
  useConnectionRoutes,
  useConnectionWorkspace,
} from './connection-workspace'
import { UpcomingApps } from './upcoming-apps'

const pageSize = 24
const categories = new Map([
  ['gmail', 'Communication'],
  ['slack', 'Communication'],
  ['calendar', 'Productivity'],
  ['notion', 'Productivity'],
  ...['github', 'neon', 'cloudflare', 'railway', 'supabase', 'trigger', 'vercel'].map(
    (id): [string, string] => [id, 'Developer tools'],
  ),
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
  const apps = (library.error ? [] : (library.data ?? [])).map((app) => ({
    ...app,
    category:
      app.origin === 'bundled' ? (categories.get(app.providerId) ?? 'Other') : 'Custom apps',
  }))
  const groups = ['All apps', ...new Set(apps.map((app) => app.category).sort())]
  const term = search.trim().toLowerCase()
  const matches = apps
    .filter(
      (app) =>
        (category === 'All apps' || app.category === category) &&
        [app.name, app.summary, app.category].join(' ').toLowerCase().includes(term),
    )
    .sort((a, b) => Number(b.available) - Number(a.available) || a.name.localeCompare(b.name))
  const custom = chooseWorkspace
    ? linkOptions({ to: '/connections/new/destination', search: { kind: 'mcp' } })
    : routes.mcp()
  return (
    <PageContent>
      <PageHeader>
        <ConnectionDestination />
        <PageTitle>Add connection</PageTitle>
        <PageDescription>Browse the app library or connect a custom MCP server.</PageDescription>
      </PageHeader>
      <div className="space-y-3">
        <div className="relative max-w-xl">
          <Icon name="search" className="absolute left-3.5 top-3 size-4 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Search apps"
            placeholder="Search apps by name or what they do…"
            className="h-10 rounded-xl bg-card pl-10"
            value={search}
            onChange={(event) => {
              setLimit(pageSize)
              setSearch(event.target.value)
            }}
          />
        </div>
        <fieldset className="flex flex-wrap gap-1.5" aria-label="App categories">
          {groups.map((group) => (
            <Button
              key={group}
              size="sm"
              variant={category === group ? 'secondary' : 'ghost'}
              className="h-7 rounded-full px-3"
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
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {matches.slice(0, limit).map((app) => {
          const selection = { provider: app.providerId, origin: app.origin, setup: app.setupId }
          const target = chooseWorkspace
            ? linkOptions({
                to: '/connections/new/destination',
                search: { kind: 'app', ...selection },
              })
            : routes.app(selection)
          const content = (
            <>
              <span className="flex items-start justify-between gap-2">
                <ProviderLogo providerId={app.origin === 'bundled' ? app.providerId : undefined} />
                {app.available && (
                  <Icon
                    name="arrowRight"
                    className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                  />
                )}
              </span>
              <span className="space-y-1">
                <span className="block font-semibold">
                  {app.name}
                  {app.multipleSetups && (
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      {app.setupId}
                    </span>
                  )}
                </span>
                <span className="line-clamp-2 text-sm leading-5 text-muted-foreground">
                  {app.summary}
                </span>
              </span>
              <span className="mt-auto text-xs text-muted-foreground">
                {app.available ? (
                  <>
                    {app.profile === 'openapi-json-v1'
                      ? 'API tools'
                      : app.origin === 'bundled'
                        ? 'Official MCP'
                        : 'MCP'}{' '}
                    ·{' '}
                    {app.authentication === 'oauth-code'
                      ? 'Connect with your account'
                      : app.authentication === 'none'
                        ? 'No sign-in required'
                        : 'Token or API key'}
                  </>
                ) : (
                  'Unavailable on this installation'
                )}
              </span>
            </>
          )
          const card =
            'group flex h-full flex-col gap-3 rounded-xl border bg-card p-4 text-card-foreground'
          return (
            <li key={JSON.stringify(selection)}>
              {app.available ? (
                <Link
                  {...target}
                  aria-label={
                    app.origin === 'bundled'
                      ? app.name
                      : `${app.name} (custom app)${app.multipleSetups ? ` · ${app.setupId}` : ''}`
                  }
                  className={`${card} transition hover:border-primary/40 hover:shadow-sm focus-visible:ring-2`}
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
      {matches.length > limit && (
        <Button variant="outline" onClick={() => setLimit(limit + pageSize)}>
          Show more apps ({matches.length - limit} remaining)
        </Button>
      )}
      {!library.isPending && !library.error && !matches.length && (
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
      <Link
        {...custom}
        className="group flex items-center gap-4 rounded-xl border border-dashed p-4 hover:bg-muted/50"
      >
        <ProviderLogo />
        <span className="flex-1">
          <span className="block text-sm font-semibold">Add MCP server</span>
          <span className="text-xs text-muted-foreground">Connect a custom server by URL.</span>
        </span>
        <Icon name="arrowRight" className="size-4" />
      </Link>
      {category === 'All apps' && <UpcomingApps search={search} />}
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
