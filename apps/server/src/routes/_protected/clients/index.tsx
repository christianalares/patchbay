import { useQueries, useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { ClientAuthorizationsTable } from '../../../components/access-groups/client-authorizations-table'
import { PersonalClients } from '../../../components/consumer/personal-clients'
import { PageHeading } from '../../../components/dashboard/page-heading'
import { EmptyState, LoadingRows, QueryError } from '../../../components/dashboard/query-state'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs'
import { ClientBots } from '../../../components/workspaces/client-bots'
import { queryOptions } from '../../../queries'

export const Route = createFileRoute('/_protected/clients/')({
  component: Clients,
})

function Clients() {
  const { personalWorkspace } = Route.useRouteContext()

  return personalWorkspace ? (
    <main className="space-y-5" key={personalWorkspace.id}>
      <h1 className="text-3xl font-semibold tracking-tight">Clients</h1>
      <Tabs defaultValue="clients" className="gap-5">
        <TabsList aria-label="Client type">
          <TabsTrigger value="clients">My clients</TabsTrigger>
          <TabsTrigger value="bots">Bots</TabsTrigger>
        </TabsList>
        <TabsContent value="clients">
          <PersonalClients personalId={personalWorkspace.id} />
        </TabsContent>
        <TabsContent value="bots">
          <ClientBots personalId={personalWorkspace.id} />
        </TabsContent>
      </Tabs>
    </main>
  ) : (
    <GroupClients />
  )
}

function GroupClients() {
  const groups = useQuery(queryOptions.accessGroups.list())
  const authorizations = useQueries({
    queries: (groups.data ?? []).map((group) => {
      return queryOptions.accessGroups.authorizations(group.id)
    }),
  })
  const pending = groups.isPending || authorizations.some((query) => query.isPending)
  const error = groups.error ?? authorizations.find((query) => query.error)?.error
  const items =
    groups.data?.flatMap((group, index) => {
      return (authorizations[index]?.data ?? []).map((authorization) => {
        return { group, authorization }
      })
    }) ?? []

  return (
    <main className="min-w-0 space-y-5">
      <PageHeading
        title="Clients"
        description="Devices and agents authorized to use your Access Groups. Labels are supplied by clients, not verified identities."
      />
      {pending && <LoadingRows label="Loading connected clients…" />}
      {error && (
        <QueryError
          title="Some clients could not be loaded"
          message={error.message}
          onRetry={() => {
            void groups.refetch()
            for (const query of authorizations) {
              void query.refetch()
            }
          }}
        />
      )}
      {items.length > 0 && <ClientAuthorizationsTable items={items} showGroup />}
      {!pending && !error && items.length === 0 && (
        <EmptyState
          title="No clients connected yet"
          description="Open an Access Group to share its MCP URL and Enrollment Password."
          icon="terminal"
        />
      )}
    </main>
  )
}
