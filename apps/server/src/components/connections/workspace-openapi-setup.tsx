import { bundledOpenapiCreateSchema, teamCredentialControlInput } from '@patchbay/contracts'
import { useForm } from '@tanstack/react-form'
import { useMutation } from '@tanstack/react-query'
import { ClientOnly, useNavigate } from '@tanstack/react-router'
import { useContext } from 'react'
import { connectionAccessDenied } from '../../lib/connection-workspace'
import { mutationOptions } from '../../mutations'
import { OwnerInput } from '../forms/owner-input'
import { TeamCredentialResource } from '../forms/team-credential-resource'
import { PageContent, PageDescription, PageFooter, PageHeader, PageTitle } from '../page'
import { Button } from '../ui/button'
import { FieldGroup } from '../ui/field'
import {
  ConnectionDestination,
  ConnectionWorkspaceContext,
  useConnectionRoutes,
  useConnectionWorkspace,
} from './connection-workspace'

export function WorkspaceOpenapiSetup({
  name,
  providerId,
  setupId,
  prerequisite,
}: {
  name: string
  providerId: string
  setupId: string
  prerequisite: string
}) {
  const scope = useConnectionWorkspace()
  const destination = useContext(ConnectionWorkspaceContext)
  const routes = useConnectionRoutes()
  const navigate = useNavigate()
  const createConnectionMutation = useMutation(mutationOptions.catalog.createBundledOpenapi(scope))
  const { isPending: pending, error } = createConnectionMutation
  const form = useForm({
    defaultValues: { name, secret: '', teamResource: '' },
    validators: {
      onSubmit: ({ value }) => {
        const parsed = bundledOpenapiCreateSchema.safeParse({
          providerId,
          setupId,
          name: value.name,
          secret: value.secret.trim(),
          ...teamCredentialControlInput(value.teamResource),
        })

        return parsed.error?.issues[0]?.message
      },
    },
    onSubmit: ({ value }) => {
      createConnectionMutation.mutate(
        {
          providerId,
          setupId,
          name: value.name,
          secret: value.secret.trim(),
          ...teamCredentialControlInput(value.teamResource),
        },
        { onSuccess: (created) => navigate(routes.details(created.id)) },
      )
    },
  })

  if (error && connectionAccessDenied(error)) {
    return <p role="alert">{error.message}</p>
  }

  return (
    <PageContent>
      <PageHeader>
        <ConnectionDestination />
        <PageTitle>Connect {name}</PageTitle>
        <PageDescription>{prerequisite}</PageDescription>
      </PageHeader>
      <ClientOnly fallback={<p role="status">Loading Connection form…</p>}>
        <form
          id="workspace-openapi-setup"
          onSubmit={(event) => {
            event.preventDefault()
            if (!pending) {
              void form.handleSubmit()
            }
          }}
        >
          <FieldGroup>
            <form.Field name="name">
              {(field) => {
                return (
                  <OwnerInput
                    id="workspace-openapi-name"
                    label="Connection name"
                    value={field.state.value}
                    onChange={field.handleChange}
                    onBlur={field.handleBlur}
                    errors={field.state.meta.errors}
                    pending={pending}
                  />
                )
              }}
            </form.Field>
            <form.Field name="secret">
              {(field) => {
                return (
                  <OwnerInput
                    id="workspace-openapi-key"
                    label="API key"
                    type="password"
                    autoComplete="new-password"
                    value={field.state.value}
                    onChange={field.handleChange}
                    onBlur={field.handleBlur}
                    errors={field.state.meta.errors}
                    pending={pending}
                  />
                )
              }}
            </form.Field>
            {destination?.kind === 'shared' && (
              <form.Field name="teamResource">
                {(field) => {
                  return (
                    <TeamCredentialResource
                      id="workspace-openapi-setup"
                      pending={pending}
                      value={field.state.value}
                      onChange={field.handleChange}
                      onBlur={field.handleBlur}
                      errors={field.state.meta.errors}
                    />
                  )
                }}
              </form.Field>
            )}
          </FieldGroup>
          {error && <p role="alert">{error.message}</p>}
          <form.Subscribe selector={(state) => state.errors}>
            {(errors) => errors.length > 0 && <p role="alert">{errors[0]}</p>}
          </form.Subscribe>
          <PageFooter>
            <Button type="submit" disabled={pending}>
              {pending ? 'Saving…' : 'Save Connection'}
            </Button>
          </PageFooter>
        </form>
      </ClientOnly>
    </PageContent>
  )
}
