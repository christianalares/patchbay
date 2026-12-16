import { useMutation } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import type { z } from 'zod'
import { mutationOptions } from '../../mutations'
import type { QueryOutput } from '../../queries'
import { RadioChoiceCard } from '../forms/radio-choice-card'
import { PageContent, PageDescription, PageFooter, PageHeader, PageTitle } from '../page'
import { Button } from '../ui/button'
import { Field, FieldGroup, FieldLabel } from '../ui/field'
import { Input } from '../ui/input'
import { RadioGroup } from '../ui/radio-group'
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
  writeSetup,
}: {
  name: string
  providerId: string
  setupId: string
  prerequisite: string
  tokenSetup?: z.input<typeof connectionAppSearch> | undefined
  writeSetup: QueryOutput['catalog']['library'][number]['writeSetup']
}) {
  const scope = useConnectionWorkspace()
  const routes = useConnectionRoutes()
  const navigate = useNavigate()
  const oauth = useMutation(mutationOptions.catalog.createBundledOAuth(scope))
  const [connectionName, setConnectionName] = useState(name)
  const [selectedSetup, setSelectedSetup] = useState(setupId)
  return (
    <PageContent>
      <PageHeader>
        <ConnectionDestination />
        <PageTitle>Connect {name}</PageTitle>
        <PageDescription>
          {writeSetup?.id === selectedSetup ? writeSetup.prerequisite : prerequisite}
        </PageDescription>
      </PageHeader>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!oauth.isPending) {
            oauth.mutate(
              { name: connectionName.trim(), providerId, setupId: selectedSetup },
              { onSuccess: (created) => navigate(routes.authentication(created.id)) },
            )
          }
        }}
      >
        <FieldGroup>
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
          {writeSetup && (
            <div className="space-y-2">
              <p id="workspace-oauth-access-label" className="text-sm font-medium">
                {name} permissions
              </p>
              <RadioGroup
                aria-labelledby="workspace-oauth-access-label"
                className="grid gap-3 sm:grid-cols-2"
                disabled={oauth.isPending}
                value={selectedSetup}
                onValueChange={setSelectedSetup}
              >
                <RadioChoiceCard id="workspace-oauth-read" value={setupId} label="Read-only" />
                <RadioChoiceCard
                  id="workspace-oauth-write"
                  value={writeSetup.id}
                  label="Read and write"
                />
              </RadioGroup>
            </div>
          )}
        </FieldGroup>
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
