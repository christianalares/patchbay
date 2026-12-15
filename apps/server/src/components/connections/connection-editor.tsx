import { useMutation } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useContext } from 'react'
import { connectionAccessDenied } from '../../lib/connection-workspace'
import { mutationOptions } from '../../mutations'
import type { QueryOutput } from '../../queries'
import { inputValidators } from '../../server-fns'
import { ConnectionForm } from '../forms/connection-form'
import { CredentialScopeTokenForm } from '../forms/credential-scope-token-form'
import { PageContent, PageDescription, PageFooter, PageHeader, PageTitle } from '../page'
import { Button } from '../ui/button'
import {
  ConnectionDestination,
  ConnectionWorkspaceContext,
  useConnectionRoutes,
  useConnectionWorkspace,
} from './connection-workspace'

export function ConnectionEditor({
  connection,
  simple = false,
  tokenOnly = false,
  preset,
}: {
  preset?: Extract<QueryOutput['catalog']['library'][number]['preset'], { kind: 'mcp' }> &
    Pick<QueryOutput['catalog']['library'][number], 'name'>
  simple?: boolean
  tokenOnly?: boolean
  connection: QueryOutput['connections']['inspect'] | undefined
}) {
  const navigate = useNavigate()
  const scope = useConnectionWorkspace()
  const destination = useContext(ConnectionWorkspaceContext)
  const shared = destination?.kind === 'shared'
  const providerIntegrations = destination?.providerIntegrations ?? true
  const routes = useConnectionRoutes()
  const createConnectionMutation = useMutation(mutationOptions.connections.create(scope))
  const editConnectionMutation = useMutation(mutationOptions.connections.edit(scope))
  const defaults: typeof inputValidators.connections.form._input = connection
    ? {
        adapter: connection.adapter,
        securityScheme: connection.securityScheme,
        securitySelections: connection.securitySelections,
        name: connection.name,
        providerName: connection.providerName,
        endpoint: connection.endpoint,
        network: scope ? 'public' : connection.network,
        allowPlaintextCredentials: scope ? false : connection.allowPlaintextCredentials,
        protocolVersion: connection.protocolVersion,
        credentialType: connection.credential.type,
        headerName: connection.credential.headerName ?? '',
        secret: '',
        teamResource: '',
      }
    : {
        adapter: 'remote-mcp',
        securityScheme: '',
        securitySelections: {},
        name: preset?.name ?? '',
        providerName: preset?.name ?? 'MCP server',
        endpoint: preset?.endpoint ?? '',
        network: 'public',
        allowPlaintextCredentials: false,
        protocolVersion: preset?.protocolVersion ?? '2025-11-25',
        credentialType: preset?.credentialType ?? 'none',
        headerName: '',
        secret: '',
        teamResource: '',
      }
  const pending = createConnectionMutation.isPending || editConnectionMutation.isPending
  const error = createConnectionMutation.error ?? editConnectionMutation.error

  if (scope && error && connectionAccessDenied(error)) {
    return <p role="alert">{error.message}</p>
  }

  function afterSave(saved: Pick<QueryOutput['connections']['inspect'], 'id' | 'credential'>) {
    return navigate(
      saved.credential.type === 'oauth' && !saved.credential.configured
        ? routes.authentication(saved.id)
        : routes.details(saved.id),
    )
  }

  function save(input: typeof inputValidators.connections.form._input) {
    const settings = inputValidators.connections.form.parse(input)

    if (connection) {
      editConnectionMutation.mutate(
        { ...settings, id: connection.id, revision: connection.revision },
        { onSuccess: afterSave },
      )
    } else {
      createConnectionMutation.mutate(settings, { onSuccess: afterSave })
    }
  }

  return (
    <PageContent>
      <PageHeader>
        {!connection && <ConnectionDestination />}
        <PageTitle>
          {tokenOnly
            ? 'Update token'
            : connection
              ? 'Edit Connection'
              : simple
                ? preset
                  ? `Connect ${preset.name}`
                  : 'Add MCP server'
                : 'Add Connection'}
        </PageTitle>
        <PageDescription>
          {preset
            ? preset.prerequisite
            : tokenOnly
              ? 'Paste a new token from your app. The saved token is never shown.'
              : connection?.adapter === 'slack-browser'
                ? 'Rename this Slack Connection. Use Authentication to reconnect its workspace and user.'
                : simple
                  ? 'Enter the server URL and choose how to authenticate.'
                  : scope
                    ? "Edit this Connection's saved name, endpoint and credential settings."
                    : 'Save a named MCP endpoint or OpenAPI service base URL. Import an OpenAPI description after saving.'}
        </PageDescription>
      </PageHeader>
      {tokenOnly ? (
        <CredentialScopeTokenForm
          id="connection-editor"
          label="New token"
          allowTeamCredential={shared}
          pending={pending}
          error={error?.message}
          onSubmit={(secret, teamResource) => save({ ...defaults, secret, teamResource })}
        />
      ) : (
        <ConnectionForm
          id="connection-editor"
          defaults={defaults}
          simple={simple}
          allowInternal={!scope}
          allowProviderOAuth={providerIntegrations && !preset && !connection?.bundledProviderId}
          allowTeamCredential={shared}
          pending={pending}
          error={error?.message}
          onSubmit={save}
        />
      )}

      <PageFooter>
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => {
            if (connection) {
              return navigate(routes.details(connection.id))
            }

            return navigate(routes.add())
          }}
        >
          Cancel
        </Button>
        <Button type="submit" form="connection-editor" disabled={pending}>
          {pending ? 'Saving…' : 'Save Connection'}
        </Button>
      </PageFooter>
    </PageContent>
  )
}

export function ConnectionMcpSetup({ advanced = false }: { advanced?: boolean }) {
  const scope = useConnectionWorkspace()
  const simple = !!scope || !advanced

  return (
    <main className="space-y-6">
      <ConnectionEditor key={String(simple)} connection={undefined} simple={simple} />
    </main>
  )
}
