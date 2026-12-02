import { useMutation } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import type { z } from 'zod'
import { mutationOptions } from '../../mutations'
import { PageContent, PageDescription, PageFooter, PageHeader, PageTitle } from '../page'
import { Button } from '../ui/button'
import { Field, FieldLabel } from '../ui/field'
import { Input } from '../ui/input'
import {
  ConnectionDestination,
  type connectionAppSearch,
  useConnectionRoutes,
  useConnectionWorkspace,
} from './connection-workspace'

export function WorkspaceOAuthSetup({
  name,
  providerId,
  setupId,
  prerequisite,
  tokenSetup,
}: {
  name: string
  providerId: string
  setupId: string
  prerequisite: string
  tokenSetup?: z.input<typeof connectionAppSearch> | undefined
}) {
  const scope = useConnectionWorkspace()
  const routes = useConnectionRoutes()
  const navigate = useNavigate()
  const oauth = useMutation(mutationOptions.catalog.createBundledOAuth(scope))
  const [connectionName, setConnectionName] = useState(name)
  return (
    <PageContent>
      <PageHeader>
        <ConnectionDestination />
        <PageTitle>Connect {name}</PageTitle>
        <PageDescription>{prerequisite}</PageDescription>
      </PageHeader>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!oauth.isPending) {
            oauth.mutate(
              { name: connectionName.trim(), providerId, setupId },
              { onSuccess: (created) => navigate(routes.authentication(created.id)) },
            )
          }
        }}
      >
        <Field>
          <FieldLabel htmlFor="workspace-oauth-name">Connection name</FieldLabel>
          <Input
            id="workspace-oauth-name"
            value={connectionName}
            onChange={(event) => setConnectionName(event.target.value)}
            required
            maxLength={100}
            disabled={oauth.isPending}
          />
        </Field>
        {oauth.error && <p role="alert">{oauth.error.message}</p>}
        <PageFooter>
          <Button type="submit" disabled={oauth.isPending || !connectionName.trim()}>
            {oauth.isPending ? 'Saving…' : 'Set up OAuth'}
          </Button>
          {tokenSetup && (
            <Link {...routes.app(tokenSetup)} className="text-sm underline">
              Use an API token
            </Link>
          )}
        </PageFooter>
      </form>
    </PageContent>
  )
}
