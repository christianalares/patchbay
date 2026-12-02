import { builtInPatchbayConnection } from '@patchbay/contracts'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'
import {
  BuiltInConnectionCard,
  ConnectionCard,
  needsAttention,
} from '../../../components/connections/connection-card'
import { PageHeading } from '../../../components/dashboard/page-heading'
import { ConnectionSearchForm } from '../../../components/forms/connection-search-form'
import { Icon } from '../../../components/icon'
import { Button, buttonVariants } from '../../../components/ui/button'
import { AllConnections } from '../../../components/workspaces/all-connections'
import { queryOptions } from '../../../queries'

export const Route = createFileRoute('/_protected/connections/')({
  validateSearch: z.object({
    upstreamAttempt: z.uuid().optional(),
    catalogUpdate: z.uuid().optional(),
    connection: z.uuid().optional(),
  }),
  beforeLoad: ({ search, context }) => {
    if (search.connection && !context.personalWorkspace) {
      if (search.catalogUpdate) {
        throw redirect({
          to: '/connections/$connectionId/update',
          params: { connectionId: search.connection },
          search: {
            catalogUpdate: search.catalogUpdate,
            upstreamAttempt: search.upstreamAttempt,
          },
          replace: true,
        })
      }

      throw redirect({
        to: '/connections/$connectionId/authentication',
        params: { connectionId: search.connection },
        search: { upstreamAttempt: search.upstreamAttempt },
        replace: true,
      })
    }
  },
  component: () => {
    const { personalWorkspace } = Route.useRouteContext()
    return personalWorkspace ? (
      <AllConnections key={personalWorkspace.id} personalId={personalWorkspace.id} />
    ) : (
      <Connections />
    )
  },
})
function Connections() {
  const connections = useQuery(queryOptions.connections.list())
  const [filters, setFilters] = useState({ query: '', attentionOnly: false })
  const all = connections.data
  const query = filters.query.trim().toLowerCase()
  const showBuiltIn =
    !all || (!filters.attentionOnly && builtInPatchbayConnection.name.toLowerCase().includes(query))
  const visible =
    all?.filter((connection) => {
      return (
        (!filters.attentionOnly || needsAttention(connection)) &&
        `${connection.name} ${connection.providerName} ${connection.sourceIdentity ?? ''} ${connection.credentialScopes.map((scope) => scope.label).join(' ')}`
          .toLowerCase()
          .includes(query)
      )
    }) ?? []
  const groups = new Map<string, typeof visible>()
  for (const connection of visible) {
    const name = connection.catalog ? connection.providerName : 'MCP servers'
    const items = groups.get(name) ?? []
    items.push(connection)
    groups.set(name, items)
  }

  return (
    <main className="space-y-8">
      <PageHeading
        title="Connections"
        description="Your apps, accounts and tools, together in one place."
        actions={
          <Link
            className={buttonVariants({
              size: 'lg',
              className: 'h-9 gap-2 px-3',
            })}
            to="/connections/new"
          >
            <Icon name="plus" />
            Add Connection
          </Link>
        }
      />
      {connections.isPending && <p role="status">Loading Connections…</p>}
      {connections.error && (
        <div role="alert">
          {connections.error.message}{' '}
          <Button variant="outline" onClick={() => void connections.refetch()}>
            Retry
          </Button>
        </div>
      )}
      {all && (
        <ConnectionSearchForm
          total={all.length + 1}
          attentionCount={all.filter(needsAttention).length}
          onChange={setFilters}
        />
      )}
      {showBuiltIn && (
        <section className="space-y-3" aria-label="Built-in Connections">
          <h2 className="text-sm font-semibold">Built-in</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <BuiltInConnectionCard />
          </div>
        </section>
      )}
      {[...groups].map(([provider, items]) => {
        return (
          <section key={provider} className="space-y-3" aria-label={`${provider} connections`}>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold">{provider}</h2>
              <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                {items.length}
              </span>
              {items.some((connection) => {
                return (
                  connection.catalog?.applied.origin === 'bundled' &&
                  connection.catalog.applied.providerId === 'slack'
                )
              }) && (
                <Link
                  to="/connections/slack-app"
                  className="ml-auto text-xs text-muted-foreground underline hover:text-foreground"
                >
                  Manage app setup
                </Link>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((connection) => {
                return <ConnectionCard key={connection.id} connection={connection} />
              })}
            </div>
          </section>
        )
      })}
      {all && !showBuiltIn && visible.length === 0 && (
        <p className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          No connections match these filters.
        </p>
      )}
    </main>
  )
}
