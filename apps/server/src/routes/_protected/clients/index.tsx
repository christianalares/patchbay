import { useQueries, useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { ClientAuthorizationsTable } from '../../../components/access-groups/client-authorizations-table'
import { PersonalClients } from '../../../components/consumer/personal-clients'
import { PageHeading } from '../../../components/dashboard/page-heading'
import { EmptyState, LoadingRows, QueryError } from '../../../components/dashboard/query-state'
import { PageMain } from '../../../components/page'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs'
import { ClientBots } from '../../../components/workspaces/client-bots'
import { queryOptions } from '../../../queries'

export const Route = createFileRoute('/_protected/clients/')({
  validateSearch: z.object({ tab: z.literal('bots').optional(), workspace: z.uuid().optional() }),
  component: Clients,
})

function Clients() {
  const { personalWorkspace } = Route.useRouteContext()
  const { tab, workspace } = Route.useSearch()
  const navigate = Route.useNavigate()

  return personalWorkspace ? (
    <PageMain key={personalWorkspace.id}>
      <PageHeading title="Clients" />
      <Tabs
        value={tab ?? 'clients'}
        onValueChange={(value) => {
          void navigate({ search: { tab: value === 'bots' ? 'bots' : undefined } })
        }}
        className="gap-4"
      >
        <TabsList aria-label="Client type">
          <TabsTrigger value="clients">My clients</TabsTrigger>
          <TabsTrigger value="bots">Bots</TabsTrigger>
        </TabsList>
        <TabsContent value="clients">
          <PersonalClients personalId={personalWorkspace.id} />
        </TabsContent>
        <TabsContent value="bots">
          <ClientBots
            personalId={personalWorkspace.id}
            workspaceId={workspace}
            onWorkspaceChange={(workspace) => {
              void navigate({ search: { tab: 'bots', workspace } })
            }}
          />
        </TabsContent>
      </Tabs>
    </PageMain>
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
    <PageMain>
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
    </PageMain>
  )
}
